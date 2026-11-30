import mongoose from "mongoose";
import { Tournament, toTournamentJSON } from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";
import { isObjectId } from "../utils/objectId.js";
import { today } from "../utils/today.js";

const CLOSED = "Registration is closed because the tournament has started.";

const full = () => new AppError(409, "This tournament is full.");

async function findOrFail(id) {
  if (!isObjectId(id)) throw new AppError(404, "Tournament not found.");
  const tournament = await Tournament.findById(id);
  if (!tournament) throw new AppError(404, "Tournament not found.");
  return tournament;
}

// Reload with the roster's display names for the response.
async function withRoster(id) {
  const tournament = await Tournament.findById(id).populate(
    "players",
    "displayName",
  );
  return toTournamentJSON(tournament, { withPlayers: true });
}

/** POST /api/tournaments/:id/registration: sign the user up. */
export async function registerPlayer(id, user) {
  const tournament = await findOrFail(id);

  if (String(tournament.organizer) === user.id) {
    throw new AppError(
      403,
      "Organizers can't register for their own tournament.",
    );
  }
  if (tournament.status !== "upcoming") throw new AppError(409, CLOSED);
  if (tournament.date < today()) {
    throw new AppError(409, "This tournament's date has passed.");
  }
  if (tournament.players.some((p) => String(p) === user.id)) {
    throw new AppError(409, "You're already registered for this tournament.");
  }
  const { players, capacity } = tournament;
  if (players.length >= capacity) throw full();

  // Checks again as it saves that the event hasn't started and the last seat is
  // empty (with 8 seats, that players.7 doesn't exist), so two players can't
  // both take the last seat. trusted() is needed because sanitizeFilter blocks
  // operators like $exists. $addToSet never adds the same player twice.
  const { matchedCount } = await Tournament.updateOne(
    {
      _id: id,
      status: "upcoming",
      [`players.${capacity - 1}`]: mongoose.trusted({ $exists: false }),
    },
    { $addToSet: { players: user.id } },
  );
  if (!matchedCount) {
    // Something changed in between. Look again to say what.
    const open = await Tournament.exists({ _id: id, status: "upcoming" });
    throw open ? full() : new AppError(409, CLOSED);
  }
  return withRoster(id);
}

/** DELETE /api/tournaments/:id/registration: drop the user. */
export async function dropPlayer(id, user) {
  const tournament = await findOrFail(id);

  if (tournament.status !== "upcoming") throw new AppError(409, CLOSED);
  if (!tournament.players.some((p) => String(p) === user.id)) {
    throw new AppError(409, "You aren't registered for this tournament.");
  }

  // Checks the status again as it saves. Without that, a drop landing just after
  // the event starts would remove someone who is already paired in round 1.
  const { matchedCount } = await Tournament.updateOne(
    { _id: id, status: "upcoming" },
    { $pull: { players: user.id } },
  );
  if (!matchedCount) throw new AppError(409, CLOSED);
  return withRoster(id);
}

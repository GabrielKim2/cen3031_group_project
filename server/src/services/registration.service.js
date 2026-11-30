import { Tournament, toTournamentJSON } from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";
import { isObjectId } from "../utils/objectId.js";

const CLOSED = "Registration is closed because the tournament has started.";

// Today as "YYYY-MM-DD" in the server's local time, to compare with the
// text dates stored on tournaments. An event today is still open.
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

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
  if (tournament.players.length >= tournament.capacity) {
    throw new AppError(409, "This tournament is full.");
  }

  // $addToSet never adds the same player twice. The checks above already
  // handled full, duplicate and started; this re-checks capacity afterward
  // in case two players grabbed the last seat at the same moment.
  const updated = await Tournament.findOneAndUpdate(
    { _id: id, status: "upcoming" },
    { $addToSet: { players: user.id } },
    { new: true },
  );
  if (!updated) {
    throw new AppError(409, "Registration is no longer available.");
  }
  if (updated.players.length > updated.capacity) {
    await Tournament.updateOne({ _id: id }, { $pull: { players: user.id } });
    throw new AppError(409, "This tournament is full.");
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

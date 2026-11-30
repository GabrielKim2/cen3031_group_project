// Business rules for running a tournament, from starting it onward. The pairing
// itself is in pairing.js, which works on plain ids and knows nothing about the
// database.
import { Tournament, toTournamentJSON } from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";
import { isObjectId } from "../utils/objectId.js";
import { pairRound } from "./pairing.js";

// A tournament needs an opponent for someone in round 1.
export const MIN_PLAYERS_TO_START = 2;

const notFound = () => new AppError(404, "Tournament not found.");
const alreadyStarted = () =>
  new AppError(409, "This tournament has already started.");

// Turns pairRound()'s pairs into a round to store: numbers the tables, and
// records a bye as a 2-0 win, since nobody will ever report it.
function buildRound(number, pairs) {
  return {
    number,
    matches: pairs.map(({ player1, player2 }, i) => ({
      table: i + 1,
      player1,
      player2,
      result: player2 === null ? { wins1: 2, wins2: 0, draws: 0 } : null,
    })),
  };
}

/**
 * POST /api/tournaments/:id/start. Closes registration and saves round 1.
 * Returns the tournament with its roster.
 */
export async function startTournament(id, user) {
  if (!isObjectId(id)) throw notFound();
  const tournament = await Tournament.findById(id);
  if (!tournament) throw notFound();

  // requireRole already checked that the user is an organizer. This checks
  // that they are the organizer of this event.
  if (String(tournament.organizer) !== user.id) {
    throw new AppError(403, "Only this tournament's organizer can start it.");
  }
  if (tournament.status !== "upcoming") throw alreadyStarted();

  const { players, capacity } = tournament;
  if (players.length < MIN_PLAYERS_TO_START) {
    throw new AppError(
      409,
      `At least ${MIN_PLAYERS_TO_START} players need to register before the tournament can start.`,
    );
  }
  // Registration adds a player and then takes them back out if that overfilled
  // the event, so for a moment the roster can be too long to start with.
  if (players.length > capacity) {
    throw new AppError(
      409,
      "More players are registered than there are seats. Please try again.",
    );
  }

  const pairs = pairRound(players.map(String), []);

  // Save only if nothing changed since the read above: still upcoming, with
  // exactly the roster that was just paired. Checking and saving in one
  // database operation means two starts can't both succeed, and nobody can
  // join or leave between being paired and registration closing.
  const started = await Tournament.findOneAndUpdate(
    { _id: id, status: "upcoming", players },
    { status: "in_progress", rounds: [buildRound(1, pairs)] },
    { returnDocument: "after", runValidators: true },
  ).populate("players", "displayName");

  if (!started) {
    // Something changed in between. Look again to say what.
    if (!(await Tournament.exists({ _id: id, status: "upcoming" }))) {
      throw alreadyStarted();
    }
    throw new AppError(409, "The player list just changed. Please try again.");
  }
  return toTournamentJSON(started, { withPlayers: true });
}

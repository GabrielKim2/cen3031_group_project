// Business rules for running a tournament, from starting it onward. The pairing
// itself is in pairing.js, which works on plain ids and knows nothing about the
// database.
import mongoose from "mongoose";
import {
  Tournament,
  toPlayerJSON,
  toRoundJSON,
  toTournamentJSON,
} from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";
import { isObjectId } from "../utils/objectId.js";
import { pairRound } from "./pairing.js";
import { computeStandings } from "./standings.js";

// A tournament needs an opponent for someone in round 1.
export const MIN_PLAYERS_TO_START = 2;

const notFound = () => new AppError(404, "Tournament not found.");
const alreadyStarted = () =>
  new AppError(409, "This tournament has already started.");

const notStarted = () =>
  new AppError(409, "The tournament hasn't started yet.");

async function findOrFail(id) {
  if (!isObjectId(id)) throw notFound();
  const tournament = await Tournament.findById(id);
  if (!tournament) throw notFound();
  return tournament;
}

// requireRole already checked that the user is an organizer. This checks that
// they are the organizer of this event.
function requireOwner(tournament, user, action) {
  if (String(tournament.organizer) !== user.id) {
    throw new AppError(403, `Only this tournament's organizer can ${action}.`);
  }
}

// The latest round, with its players' names, in the shape the API sends.
async function currentRoundJSON(tournament) {
  await tournament.populate(
    "rounds.matches.player1 rounds.matches.player2",
    "displayName",
  );
  return toRoundJSON(tournament.rounds.at(-1));
}

// Stored rounds hold ObjectIds. pairing.js and standings.js work on plain
// strings, where === and Map lookups compare the text.
function withPlainIds(rounds) {
  return rounds.map(({ number, matches }) => ({
    number,
    matches: matches.map(({ player1, player2, result }) => ({
      player1: String(player1),
      player2: player2 && String(player2),
      result,
    })),
  }));
}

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
  const tournament = await findOrFail(id);

  requireOwner(tournament, user, "start it");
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

/** GET /api/tournaments/:id/rounds/current: the latest round's pairings. */
export async function getCurrentRound(id) {
  const tournament = await findOrFail(id);
  if (!tournament.rounds.length) throw notStarted();
  return currentRoundJSON(tournament);
}

/**
 * GET /api/tournaments/:id/standings: every player, best first. Calculated
 * from the results each time, so it can't disagree with them.
 */
export async function getStandings(id) {
  const tournament = await findOrFail(id);
  if (!tournament.rounds.length) throw notStarted();

  const standings = computeStandings(
    tournament.players.map(String),
    withPlainIds(tournament.rounds),
  );

  // computeStandings returns ids. Swap each for the player's public details.
  await tournament.populate("players", "displayName");
  const byId = new Map(tournament.players.map((p) => [p.id, p]));
  return standings.map(({ playerId, ...record }) => ({
    player: toPlayerJSON(byId.get(playerId)),
    ...record,
  }));
}

/**
 * POST /api/tournaments/:id/matches/:matchId/result. Saves a result for a match
 * in the current round. Reporting again replaces it, which is how mistakes are
 * corrected. `result` is already validated. Returns the updated round.
 */
export async function reportResult(id, matchId, result, user) {
  const tournament = await findOrFail(id);
  requireOwner(tournament, user, "report results");

  const { rounds, status } = tournament;
  if (!rounds.length) throw notStarted();
  if (status === "completed") {
    throw new AppError(409, "This tournament is over.");
  }

  // Only the current round: later pairings were made from earlier results.
  const r = rounds.length - 1;
  const m = rounds[r].matches.findIndex((match) => match.id === matchId);
  if (m === -1) throw new AppError(404, "Match not found.");
  if (!rounds[r].matches[m].player2) {
    throw new AppError(409, "A bye doesn't need a result.");
  }

  // Write this one result and nothing else, so two tables reported at the same
  // moment don't undo each other. Save only if no round was added and the
  // event didn't end since the read above. trusted() is needed because
  // sanitizeFilter blocks operators like $size in filters.
  const updated = await Tournament.findOneAndUpdate(
    {
      _id: id,
      status: "in_progress",
      rounds: mongoose.trusted({ $size: rounds.length }),
    },
    { [`rounds.${r}.matches.${m}.result`]: result },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) {
    throw new AppError(409, "This round just ended. Please reload the page.");
  }
  return currentRoundJSON(updated);
}

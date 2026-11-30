// Business rules for tournaments. Like auth.service.js, nothing here knows
// about Express (no req or res): functions take plain values, return plain
// values, and throw AppError when something is wrong.
import { Tournament, toTournamentJSON } from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";
import { isObjectId } from "../utils/objectId.js";

const notFound = () => new AppError(404, "Tournament not found.");

/**
 * Creates a tournament from already-validated input. The organizer comes from
 * the signed-in user, never from the request body, so nobody can create an
 * event in someone else's name. New events always start "upcoming" and empty.
 */
export async function createTournament(input, organizer) {
  const tournament = await Tournament.create({
    ...input,
    organizer: organizer.id,
    status: "upcoming",
    players: [],
  });
  return toTournamentJSON(tournament, { withPlayers: true });
}

/** One tournament with its roster: GET /api/tournaments/:id. */
export async function getTournament(id) {
  if (!isObjectId(id)) throw notFound();

  // populate() swaps each player id for that user's document. The second
  // argument picks which fields to load: only the public displayName, never
  // the email.
  const tournament = await Tournament.findById(id).populate(
    "players",
    "displayName",
  );
  if (!tournament) throw notFound();
  return toTournamentJSON(tournament, { withPlayers: true });
}

// Soonest date first. `time` is display text ("10:00 AM" vs "6:30 PM"), which
// doesn't sort by clock time, so same-day events keep the order they were
// created in. _id breaks any remaining tie, so the order never changes between
// requests.
const SOONEST_FIRST = { date: 1, createdAt: 1, _id: 1 };

// Shared by both lists below. List responses leave out the roster, so nothing
// is populated: playerCount only needs the number of stored ids. Rounds aren't
// sent either, so "-rounds" tells MongoDB not to load them.
async function findSummaries(filter) {
  const tournaments = await Tournament.find(filter)
    .select("-rounds")
    .sort(SOONEST_FIRST);
  return tournaments.map((t) => toTournamentJSON(t));
}

/**
 * GET /api/tournaments. `filters` is already validated and may hold format,
 * status, and organizer; several filters must all match. {} matches everything.
 */
export function listTournaments(filters) {
  return findSummaries(filters);
}

/** GET /api/users/me/tournaments: events the user organizes or plays in. */
export function listMyTournaments(user) {
  // { players: id } on an array field means "the array contains this id".
  return findSummaries({ $or: [{ organizer: user.id }, { players: user.id }] });
}

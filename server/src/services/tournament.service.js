// Business rules for tournaments. Like auth.service.js, nothing here knows
// about Express (no req or res): functions take plain values, return plain
// values, and throw AppError when something is wrong.
import { Tournament, toTournamentJSON } from "../models/Tournament.js";
import { AppError } from "../utils/AppError.js";

// A MongoDB id is 24 hex characters. Checking first turns "/tournaments/abc"
// into a clean 404 instead of a database CastError (which would be a 500).
const OBJECT_ID = /^[0-9a-f]{24}$/i;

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
  if (!OBJECT_ID.test(id)) throw notFound();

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

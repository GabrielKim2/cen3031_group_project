import {
  advanceRound,
  getCurrentRound,
  getStandings,
  reportResult,
  startTournament,
} from "../services/rounds.service.js";
import {
  createTournament,
  getTournament,
  listTournaments,
} from "../services/tournament.service.js";
import { AppError } from "../utils/AppError.js";
import {
  validateCreateTournament,
  validateMatchResult,
  validateTournamentFilters,
} from "../validation/tournament.validation.js";

// GET /api/tournaments?format=&status=&organizer= (public)
export async function list(req, res) {
  const { value, errors } = validateTournamentFilters(req.query);
  if (Object.keys(errors).length) {
    throw new AppError(400, "Please fix the tournament filters.", errors);
  }
  res.json(await listTournaments(value));
}

// POST /api/tournaments (organizers only; see tournaments.routes.js)
export async function create(req, res) {
  const { value, errors } = validateCreateTournament(req.body);
  if (Object.keys(errors).length) {
    throw new AppError(400, "Please fix the highlighted fields.", errors);
  }
  const tournament = await createTournament(value, req.user);
  res.status(201).json(tournament);
}

// POST /api/tournaments/:id/start (the event's organizer only)
export async function start(req, res) {
  res.json(await startTournament(req.params.id, req.user));
}

// GET /api/tournaments/:id (public)
export async function show(req, res) {
  res.json(await getTournament(req.params.id));
}

// GET /api/tournaments/:id/rounds/current (public)
export async function currentRound(req, res) {
  res.json(await getCurrentRound(req.params.id));
}

// GET /api/tournaments/:id/standings (public)
export async function standings(req, res) {
  res.json(await getStandings(req.params.id));
}

// POST /api/tournaments/:id/matches/:matchId/result (the event's organizer only)
export async function report(req, res) {
  const { value, errors } = validateMatchResult(req.body);
  if (Object.keys(errors).length) {
    throw new AppError(
      400,
      "That isn't a possible best-of-three result.",
      errors,
    );
  }
  const { id, matchId } = req.params;
  res.json(await reportResult(id, matchId, value, req.user));
}

// POST /api/tournaments/:id/rounds/next (the event's organizer only)
export async function nextRound(req, res) {
  res.json(await advanceRound(req.params.id, req.user));
}

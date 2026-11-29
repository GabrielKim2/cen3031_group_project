import {
  createTournament,
  getTournament,
} from "../services/tournament.service.js";
import { AppError } from "../utils/AppError.js";
import { validateCreateTournament } from "../validation/tournament.validation.js";

// POST /api/tournaments (organizers only; see tournaments.routes.js)
export async function create(req, res) {
  const { value, errors } = validateCreateTournament(req.body);
  if (Object.keys(errors).length) {
    throw new AppError(400, "Please fix the highlighted fields.", errors);
  }
  const tournament = await createTournament(value, req.user);
  res.status(201).json(tournament);
}

// GET /api/tournaments/:id (public)
export async function show(req, res) {
  res.json(await getTournament(req.params.id));
}

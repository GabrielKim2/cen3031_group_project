import { registerUser } from "../services/auth.service.js";
import { listMyTournaments } from "../services/tournament.service.js";
import { AppError } from "../utils/AppError.js";
import { validateRegister } from "../validation/auth.validation.js";

// POST /api/users/register
// Express 5 forwards errors thrown in async handlers to the error handler,
// so there's no try/catch here.
export async function register(req, res) {
  const { value, errors } = validateRegister(req.body);
  if (Object.keys(errors).length) {
    throw new AppError(400, "Please fix the highlighted fields.", errors);
  }
  const session = await registerUser(value);
  res.status(201).json(session);
}

// GET /api/users/me/tournaments
// "me" is whoever the token belongs to. The URL holds no user id, so there is
// no way to ask for someone else's list.
export async function myTournaments(req, res) {
  res.json(await listMyTournaments(req.user));
}

import {
  dropPlayer,
  registerPlayer,
} from "../services/registration.service.js";

// POST /api/tournaments/:id/registration (signed in)
export async function register(req, res) {
  res.status(201).json(await registerPlayer(req.params.id, req.user));
}

// DELETE /api/tournaments/:id/registration (signed in)
export async function drop(req, res) {
  res.json(await dropPlayer(req.params.id, req.user));
}

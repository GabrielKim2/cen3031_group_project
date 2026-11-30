import { Router } from "express";
import {
  create,
  currentRound,
  list,
  show,
  standings,
  start,
} from "../controllers/tournaments.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";

// Mounted at /api/tournaments in app.js.
export const tournamentsRouter = Router();

// Anyone can browse events, signed in or not.
tournamentsRouter.get("/", list);

// Runs left to right: who are you (401)? are you an organizer (403)? then create.
tournamentsRouter.post("/", requireAuth, requireRole("organizer"), create);

// Anyone can view an event, signed in or not.
tournamentsRouter.get("/:id", show);

// requireRole stops players here. The service then checks that this organizer
// owns this event, which needs the database.
tournamentsRouter.post(
  "/:id/start",
  requireAuth,
  requireRole("organizer"),
  start,
);

// Anyone can follow an event. ":id" matches one path segment only, so these
// longer paths never reach "/:id" above.
tournamentsRouter.get("/:id/rounds/current", currentRound);
tournamentsRouter.get("/:id/standings", standings);

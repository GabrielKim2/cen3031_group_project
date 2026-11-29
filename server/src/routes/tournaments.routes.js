import { Router } from "express";
import { create, show } from "../controllers/tournaments.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";

// Mounted at /api/tournaments in app.js.
export const tournamentsRouter = Router();

// Runs left to right: who are you (401)? are you an organizer (403)? then create.
tournamentsRouter.post("/", requireAuth, requireRole("organizer"), create);

// Anyone can view an event, signed in or not.
tournamentsRouter.get("/:id", show);

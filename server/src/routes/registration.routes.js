import { Router } from "express";
import { drop, register } from "../controllers/registration.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";

// Also mounted at /api/tournaments in app.js, next to tournamentsRouter.
// Its paths (/:id/registration) don't overlap with his, so Express falls
// through between the two routers.
export const registrationRouter = Router();

registrationRouter.post("/:id/registration", requireAuth, register);
registrationRouter.delete("/:id/registration", requireAuth, drop);

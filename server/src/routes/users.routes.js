import { Router } from "express";
import { myTournaments, register } from "../controllers/users.controller.js";
import { requireAuth } from "../middleware/requireAuth.js";

// Mounted at /api/users in app.js.
export const usersRouter = Router();

usersRouter.post("/register", register);
usersRouter.get("/me/tournaments", requireAuth, myTournaments);

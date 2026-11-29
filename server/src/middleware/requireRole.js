import { AppError } from "../utils/AppError.js";

/**
 * Lets a request through only if the signed-in user has `role`.
 * Must come after requireAuth, which sets req.user.
 *
 * requireRole("organizer") does not check anything itself: it builds and
 * returns the middleware function that does. That way one file covers every
 * role, and the route reads like a sentence:
 *
 *   router.post("/", requireAuth, requireRole("organizer"), create)
 *
 * 401 means "we don't know who you are" (requireAuth's job). 403 means "we
 * know who you are, and you aren't allowed" (this one's job).
 */
export function requireRole(role) {
  return function checkRole(req, res, next) {
    if (req.user?.role !== role) {
      throw new AppError(403, `Only ${role}s can do this.`);
    }
    next();
  };
}

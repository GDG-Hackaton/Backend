import { logger } from "../utils/logger.js";

const normalizeRole = (role) => String(role || "").trim().toUpperCase();

export const requireRole = (requiredRoles) => {
  return (req, res, next) => {
    try {
      const user = req.user;

      if (!user) {
        return res.status(401).json({
          success: false,
          error: "Authentication required",
        });
      }

      const roles = Array.isArray(requiredRoles)
        ? requiredRoles.map(normalizeRole)
        : [normalizeRole(requiredRoles)];

      if (!roles.includes(normalizeRole(user.role))) {
        return res.status(403).json({
          success: false,
          error: "Insufficient permissions",
        });
      }

      next();
    } catch (error) {
      logger.error("RBAC middleware error:", error);
      res.status(500).json({
        success: false,
        error: "Authorization check failed",
      });
    }
  };
};

export const requireAdmin = requireRole("ADMIN");
export const requireCoordinator = requireRole(["ADMIN", "COORDINATOR"]);
export const requireVerifiedVolunteer = requireRole([
  "ADMIN",
  "COORDINATOR",
  "VERIFIED_VOLUNTEER",
]);

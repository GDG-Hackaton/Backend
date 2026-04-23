import { logger } from "../utils/logger.js";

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
        ? requiredRoles
        : [requiredRoles];

      if (!roles.includes(user.role)) {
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

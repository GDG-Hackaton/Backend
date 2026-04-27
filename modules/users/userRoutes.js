import { Router } from "express";
import * as userController from "./userController.js";
import { authenticateRequest } from "../../middleware/apiMiddleware.js";

const router = Router();

// Authentication
router.post("/register", userController.register);
router.post("/auth", userController.login);
router.post("/signin", userController.login); // Alias for signin

// Profile
router.get("/me", authenticateRequest, userController.getProfile);

// Volunteer Stats
router.get(
  "/volunteer/stats/:deviceId",
  authenticateRequest,
  userController.getVolunteerStats,
);

export default router;

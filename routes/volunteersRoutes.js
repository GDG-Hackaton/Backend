import { Router } from "express";
import * as userController from "../modules/users/userController.js";

const router = Router();

// Volunteer registration (alias for user registration)
router.post("/register", userController.register);

export default router;

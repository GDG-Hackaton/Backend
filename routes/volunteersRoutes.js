import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import User from "../modules/users/User.js";
import * as userController from "../modules/users/userController.js";

const router = Router();

// Volunteer registration (signed-in users only)
// This matches what `client/src/pages/VolunteerOperationsPage.jsx` posts to:
// POST /api/volunteers/register { deviceId, name, phone }
router.post("/register", authenticate, async (req, res) => {
  try {
    const { deviceId, name, phone } = req.body || {};

    if (
      !deviceId ||
      typeof deviceId !== "string" ||
      deviceId.trim().length < 3
    ) {
      return res.status(400).json({
        success: false,
        error: "deviceId is required",
      });
    }

    const currentUserId = req.user?.id;
    if (!currentUserId) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }

    const currentUser = await User.findById(currentUserId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        error: "User not found",
      });
    }

    // Avoid assigning the same deviceId to multiple accounts.
    const existing = await User.findOne({ deviceId: deviceId.trim() });
    if (existing && String(existing._id) !== String(currentUser._id)) {
      return res.status(400).json({
        success: false,
        error: "This deviceId is already registered",
      });
    }

    currentUser.deviceId = deviceId.trim();
    if (typeof name === "string" && name.trim()) currentUser.name = name.trim();
    if (typeof phone === "string") {
      const trimmed = phone.trim();
      currentUser.phone = trimmed.length ? trimmed : undefined;
    }

    currentUser.role = "VERIFIED_VOLUNTEER";

    // Keep presence/availability logic consistent with the realtime layer.
    if (!currentUser.volunteerStatus) {
      currentUser.volunteerStatus = {
        isAvailable: false,
        currentZone: { coordinates: [], assignedAt: new Date() },
        lastActive: new Date(),
        totalSearches: 0,
      };
    } else {
      currentUser.volunteerStatus.isAvailable = Boolean(
        currentUser.volunteerStatus.isAvailable,
      );
    }

    await currentUser.save();

    return res.json({
      success: true,
      data: {
        userId: currentUser._id,
        deviceId: currentUser.deviceId,
        role: currentUser.role,
      },
      message: "Volunteer registered successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || "Volunteer registration failed",
    });
  }
});

export default router;

import User from "./User.js";
import jwt from "jsonwebtoken";
import broadcastRecipientController from "../broadcast/broadcastRecipientController.js";

export const register = async (req, res) => {
  try {
    const { deviceId, name, phone } = req.body;

    let user = await User.findOne({ deviceId });
    if (user) {
      return res
        .status(400)
        .json({ success: false, error: "Device already registered" });
    }

    user = new User({ deviceId, name, phone, role: "VERIFIED_VOLUNTEER" });
    await user.save();

    // Add to SMS broadcast recipients if phone provided
    if (phone) {
      try {
        await broadcastRecipientController.addRecipient("sms", phone, {
          name: name || "Volunteer",
          tags: ["volunteer"],
          language: "en", // Could be detected from location
        });
      } catch (error) {
        console.warn("Failed to add SMS recipient:", error.message);
        // Don't fail registration if SMS addition fails
      }
    }

    res
      .status(201)
      .json({ success: true, message: "User registered successfully" });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const login = async (req, res) => {
  try {
    const { deviceId } = req.body;
    const user = await User.findOne({ deviceId });

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const token = jwt.sign(
      { userId: user._id, deviceId: user.deviceId, role: user.role },
      process.env.JWT_SECRET || "reunite_secret_key",
      { expiresIn: "7d" },
    );

    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user._id,
          deviceId: user.deviceId,
          name: user.name,
          phone: user.phone,
          role: user.role,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getProfile = async (req, res) => {
  try {
    const { auth } = req;
    const deviceId =
      auth?.deviceId || req.body.deviceId || req.headers["x-device-id"];

    if (!deviceId) {
      return res
        .status(401)
        .json({ success: false, error: "Authentication required" });
    }

    let user = auth?.user;
    if (!user) {
      user = await User.findOne({ deviceId });
    }

    if (!user) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    res.json({
      success: true,
      data: {
        id: user._id,
        deviceId: user.deviceId,
        name: user.name,
        phone: user.phone,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getVolunteerStats = async (req, res) => {
  try {
    const { deviceId } = req.params;
    // Mocking stats for the robust feel; in production, query aggregations
    const stats = {
      casesAssisted: 12,
      totalSearches: 48,
      trustScore: 94,
      currentZone: "Bole District",
    };

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

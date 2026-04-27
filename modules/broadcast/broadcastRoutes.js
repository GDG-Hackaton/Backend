import express from "express";
import { authenticate } from "../../middleware/auth.middleware.js";
import { requireAdmin } from "../../middleware/rbacMiddleware.js";
import broadcastRecipientController from "./broadcastRecipientController.js";
import { broadcastService } from "../../services/broadcastService.js";

const router = express.Router();

router.use(authenticate, requireAdmin);

// Get all recipients
router.get("/recipients", async (req, res) => {
  try {
    const { platform, activeOnly } = req.query;
    const recipients = await broadcastRecipientController.getRecipients(
      platform,
      activeOnly !== "false",
    );
    res.json(recipients);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Add recipient
router.post("/recipients", async (req, res) => {
  try {
    const { platform, identifier, name, priority, language, tags } = req.body;

    if (!platform || !identifier) {
      return res
        .status(400)
        .json({ error: "Platform and identifier are required" });
    }

    const recipient = await broadcastRecipientController.addRecipient(
      platform,
      identifier,
      {
        name,
        priority,
        language,
        tags,
      },
    );

    res.status(201).json(recipient);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update recipient
router.put("/recipients/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    const recipient = await broadcastRecipientController.updateRecipient(
      id,
      updates,
    );
    if (!recipient) {
      return res.status(404).json({ error: "Recipient not found" });
    }

    res.json(recipient);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete recipient
router.delete("/recipients/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const recipient = await broadcastRecipientController.removeRecipient(id);

    if (!recipient) {
      return res.status(404).json({ error: "Recipient not found" });
    }

    res.json({ message: "Recipient removed successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get recipients by tags
router.get("/recipients/tags", async (req, res) => {
  try {
    const { tags, platform } = req.query;
    if (!tags) {
      return res.status(400).json({ error: "Tags parameter is required" });
    }

    const tagArray = tags.split(",").map((tag) => tag.trim());
    const recipients = await broadcastRecipientController.getRecipientsByTags(
      tagArray,
      platform,
    );

    res.json(recipients);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Broadcast message
router.post("/broadcast", async (req, res) => {
  try {
    const { platform, message, caseId, language, tags } = req.body;

    if (!platform || !message) {
      return res
        .status(400)
        .json({ error: "Platform and message are required" });
    }

    const result = await broadcastService.broadcastMessage(
      platform,
      message,
      caseId,
      language,
      tags || [],
    );

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get broadcast stats
router.get("/stats", async (req, res) => {
  try {
    const recipientStats = await broadcastRecipientController.getStats();
    const platformStats = broadcastService.getStats();

    res.json({
      recipients: recipientStats,
      platforms: platformStats,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;

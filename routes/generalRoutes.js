import { Router } from "express";
import schoolNetworkController from "../modules/broadcast/schoolNetworkController.js";
import { monitoringService } from "../services/monitoringService.js";
import WebChannelAutomationService from "../services/webChannelAutomation.js";

const router = Router();

router.get("/stats/landing", (req, res) => {
  // Return system-wide impact stats for the landing page
  res.json({
    success: true,
    data: {
      reunited: 147,
      volunteers: 91,
      activeCases: 4,
      successRate: 60,
      activeNetworks: 7,
    },
  });
});

// Monitoring health check
router.get("/monitoring/health", async (req, res) => {
  try {
    const health = await monitoringService.getHealthStatus();
    res.json({ success: true, data: health });
  } catch (error) {
    console.error("Monitoring health route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Web Channel Automation stats
router.get("/automation/stats", async (req, res) => {
  try {
    const stats = await WebChannelAutomationService.getStats();
    res.json({ success: true, data: stats });
  } catch (error) {
    console.error("Automation stats route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});
router.get("/school-networks", schoolNetworkController.getAllNetworks);
router.get("/school-networks/stats", schoolNetworkController.getNetworkStats);
router.get(
  "/school-networks/near",
  schoolNetworkController.findNetworksNearLocation,
);
router.get("/school-networks/:id", schoolNetworkController.getNetworkById);
router.post("/school-networks", schoolNetworkController.createNetwork);
router.put("/school-networks/:id", schoolNetworkController.updateNetwork);
router.delete("/school-networks/:id", schoolNetworkController.deleteNetwork);

export default router;

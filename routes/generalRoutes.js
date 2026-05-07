import { Router } from "express";
import schoolNetworkController from "../modules/broadcast/schoolNetworkController.js";
import { monitoringService } from "../services/monitoringService.js";
import WebChannelAutomationService from "../services/webChannelAutomation.js";
import Case from "../modules/cases/Case.js";
import { WantedPost } from "../modules/wanted/models/WantedPost.js";
import SchoolNetwork from "../modules/broadcast/SchoolNetwork.js";

const router = Router();

router.get("/stats/landing", async (req, res) => {
  try {
    const [
      resolvedCases,
      reconnectedPosts,
      activeCases,
      activeWantedPosts,
      totalCases,
      totalWantedPosts,
      activeNetworks,
    ] = await Promise.all([
      Case.countDocuments({ status: "resolved", "resolution.outcome": "found_safe" }),
      WantedPost.countDocuments({ status: "reconnected" }),
      Case.countDocuments({ status: "active" }),
      WantedPost.countDocuments({ status: "active" }),
      Case.countDocuments(),
      WantedPost.countDocuments(),
      SchoolNetwork.countDocuments({ isActive: true }),
    ]);

    const reunited = resolvedCases + reconnectedPosts;
    const total = totalCases + totalWantedPosts;
    const successRate = total > 0 ? Math.round((reunited / total) * 100) : 0;

    res.json({
      success: true,
      data: {
        reunited,
        volunteers: 0,
        activeCases: activeCases + activeWantedPosts,
        successRate,
        activeNetworks,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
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

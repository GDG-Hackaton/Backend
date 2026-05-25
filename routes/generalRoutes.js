import { Router } from "express";
import schoolNetworkController from "../modules/broadcast/schoolNetworkController.js";
import { monitoringService } from "../services/monitoringService.js";
import WebChannelAutomationService from "../services/webChannelAutomation.js";
import Case from "../modules/cases/Case.js";
import { WantedPost } from "../modules/wanted/models/WantedPost.js";
import SchoolNetwork from "../modules/broadcast/SchoolNetwork.js";
import MonitoringEvent from "../models/MonitoringEvent.js";
import { metricsService } from "../services/metricsService.js";
import { env } from "../config/env.js";

const router = Router();

const requireMonitoringAccess = (req, res, next) => {
  // In production we require an admin token to avoid exposing operational data publicly.
  if (!env.isProduction) return next();

  const expected = process.env.ADMIN_API_TOKEN;
  if (!expected) {
    // If no token configured, keep these endpoints effectively disabled.
    return res.status(404).json({ success: false, error: "Not found" });
  }

  const provided = req.headers["x-admin-token"];
  if (provided && provided === expected) return next();

  return res.status(403).json({ success: false, error: "Admin access required" });
};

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

router.get("/monitoring/dashboard", requireMonitoringAccess, (req, res) => {
  try {
    const dashboard = monitoringService.getDashboardData();
    res.json({ success: true, data: dashboard });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get("/metrics", requireMonitoringAccess, (req, res) => {
  try {
    res.json({ success: true, data: metricsService.getMetrics() });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Client-side monitoring beacon (errors + perf), best-effort storage.
router.post("/monitoring/client-event", async (req, res) => {
  try {
    const payload = req.body || {};

    // Basic shape + size guards
    const type = String(payload.type || "client_event").slice(0, 64);
    const details = payload.details && typeof payload.details === "object" ? payload.details : {};
    const endpoint = String(payload.path || payload.url || "").slice(0, 256);
    const method = String(payload.method || "CLIENT").slice(0, 16);

    // Avoid storing any huge blobs
    const safeDetails = JSON.parse(
      JSON.stringify(details, (key, value) => {
        if (typeof value === "string" && value.length > 1000) return value.slice(0, 1000);
        return value;
      }),
    );

    // Store in Mongo if connected; otherwise just accept.
    if (env.isProduction) {
      MonitoringEvent.create({
        type: "alert",
        endpoint,
        method,
        details: {
          type,
          language: payload.language,
          userAgent: payload.userAgent,
          referrer: payload.referrer,
          ...safeDetails,
        },
      }).catch(() => undefined);
    }

    res.json({ success: true });
  } catch (error) {
    res.status(200).json({ success: true }); // never break the client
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

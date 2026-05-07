import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/rbacMiddleware.js";
import {
  chapaWebhookController,
  createDonationIntentController,
  getMyKycController,
  getOrganizationDashboardController,
  getOverviewController,
  getPaymentProvidersController,
  getPendingKycController,
  reviewKycController,
  submitKycController,
  telebirrWebhookController,
} from "../modules/funding/funding.controller.js";
import CollaborationRequest from "../models/CollaborationRequest.js";
import SupportRequest from "../models/SupportRequest.js";
import SchoolNetwork from "../modules/broadcast/SchoolNetwork.js";

const router = Router();

router.get("/overview", getOverviewController);
router.get("/organizations/dashboard", getOrganizationDashboardController);
router.get("/payments/providers", getPaymentProvidersController);
router.post("/donations/intent", createDonationIntentController);
router.post("/kyc/submit", authenticate, submitKycController);
router.get("/kyc/me", authenticate, getMyKycController);
router.get("/kyc/pending", authenticate, requireAdmin, getPendingKycController);
router.patch("/kyc/:id/review", authenticate, requireAdmin, reviewKycController);
router.post("/webhooks/chapa", chapaWebhookController);
router.post("/webhooks/telebirr", telebirrWebhookController);

router.post("/organizations/collaboration-requests", authenticate, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const payload = req.body || {};
    if (!payload.organizationName || !payload.contactName || !payload.contactEmail || !payload.proposal) {
      return res.status(400).json({
        success: false,
        error: "Organization name, contact, email, and proposal are required.",
      });
    }
    const created = await CollaborationRequest.create({
      userId,
      organizationName: payload.organizationName,
      organizationType: payload.organizationType,
      contactName: payload.contactName,
      contactEmail: payload.contactEmail,
      contactPhone: payload.contactPhone,
      region: payload.region,
      proposal: payload.proposal,
      capabilities: Array.isArray(payload.capabilities) ? payload.capabilities : [],
      preferredChannels: Array.isArray(payload.preferredChannels) ? payload.preferredChannels : [],
    });
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get("/organizations/collaboration-requests", authenticate, requireAdmin, async (req, res) => {
  try {
    const records = await CollaborationRequest.find().sort({ createdAt: -1 }).limit(200);
    return res.json({ success: true, data: records });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.patch("/organizations/collaboration-requests/:id/review", authenticate, requireAdmin, async (req, res) => {
  try {
    const decision = req.body?.decision;
    if (!["approved", "rejected", "on_hold"].includes(decision)) {
      return res.status(400).json({ success: false, error: "Invalid decision value." });
    }
    const reviewerId = req.user?.id || req.user?.userId;
    const updated = await CollaborationRequest.findByIdAndUpdate(
      req.params.id,
      {
        status: decision,
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        reviewNotes: req.body?.reviewNotes || "",
      },
      { new: true },
    );
    if (!updated) return res.status(404).json({ success: false, error: "Request not found." });
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/organizations/support-requests", authenticate, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const payload = req.body || {};
    if (!payload.organizationName || !payload.requestType || !payload.title || !payload.details) {
      return res.status(400).json({
        success: false,
        error: "Organization, request type, title, and details are required.",
      });
    }
    const created = await SupportRequest.create({
      requestedByUserId: userId,
      organizationName: payload.organizationName,
      organizationType: payload.organizationType,
      requestType: payload.requestType,
      urgencyLevel: payload.urgencyLevel || "medium",
      title: payload.title,
      details: payload.details,
      location: payload.location,
      neededBefore: payload.neededBefore || null,
    });
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get("/organizations/support-requests", authenticate, async (req, res) => {
  try {
    const isAdmin = ["ADMIN", "COORDINATOR"].includes(String(req.user?.role || "").toUpperCase());
    const userId = req.user?.id || req.user?.userId;
    const query = isAdmin ? {} : { requestedByUserId: userId };
    const records = await SupportRequest.find(query).sort({ createdAt: -1 }).limit(200);
    return res.json({ success: true, data: records });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.patch("/organizations/support-requests/:id", authenticate, requireAdmin, async (req, res) => {
  try {
    const allowedStatus = ["open", "in_progress", "resolved", "cancelled"];
    const nextStatus = req.body?.status;
    if (nextStatus && !allowedStatus.includes(nextStatus)) {
      return res.status(400).json({ success: false, error: "Invalid support request status." });
    }
    const reviewerId = req.user?.id || req.user?.userId;
    const updated = await SupportRequest.findByIdAndUpdate(
      req.params.id,
      {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(req.body?.assignedTo ? { assignedTo: req.body.assignedTo } : {}),
        ...(req.body?.resolutionNotes ? { resolutionNotes: req.body.resolutionNotes } : {}),
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
      },
      { new: true },
    );
    if (!updated) return res.status(404).json({ success: false, error: "Support request not found." });
    return res.json({ success: true, data: updated });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/organizations/school-networks", authenticate, async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.name || !payload.region) {
      return res.status(400).json({ success: false, error: "Name and region are required." });
    }
    const created = await SchoolNetwork.create({
      name: payload.name,
      region: payload.region,
      contact: payload.contact || {},
      organizationType: payload.organizationType || "school",
      location: payload.location || {},
      schoolCount: payload.schoolCount || 0,
      volunteerCount: payload.volunteerCount || 0,
      security: {
        kycVerified: Boolean(payload.security?.kycVerified),
        safeguardingPolicyAccepted: Boolean(payload.security?.safeguardingPolicyAccepted),
        dataProtectionOfficer: payload.security?.dataProtectionOfficer || "",
        emergencyPhone: payload.security?.emergencyPhone || "",
      },
      operations: {
        incidentResponseLead: payload.operations?.incidentResponseLead || "",
        availableResources: Array.isArray(payload.operations?.availableResources)
          ? payload.operations.availableResources
          : [],
        activeCoverageZones: Array.isArray(payload.operations?.activeCoverageZones)
          ? payload.operations.activeCoverageZones
          : [],
        maxConcurrentCases: Number(payload.operations?.maxConcurrentCases || 0),
      },
      notes: payload.notes || "",
      tags: Array.isArray(payload.tags) ? payload.tags : [],
    });
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;

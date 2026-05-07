import {
  createDonationIntent,
  getFundingOverview,
  getMyKyc,
  getOrganizationDashboard,
  getPaymentProviders,
  getPendingKyc,
  processWebhook,
  reviewKyc,
  submitKyc,
} from "./funding.service.js";

function sendError(res, error) {
  return res
    .status(error.statusCode || 500)
    .json({ success: false, error: error.message || "Request failed" });
}

export async function getOverviewController(req, res) {
  try {
    const data = await getFundingOverview();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getOrganizationDashboardController(req, res) {
  try {
    const data = await getOrganizationDashboard();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getPaymentProvidersController(req, res) {
  try {
    return res.json({ success: true, data: getPaymentProviders() });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function createDonationIntentController(req, res) {
  try {
    const data = await createDonationIntent(req.body || {});
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function submitKycController(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await submitKyc(userId, req.body || {});
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getMyKycController(req, res) {
  try {
    const userId = req.user?.id || req.user?.userId;
    const data = await getMyKyc(userId);
    return res.json({ success: true, data: data || null });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function getPendingKycController(req, res) {
  try {
    const data = await getPendingKyc();
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function reviewKycController(req, res) {
  try {
    const reviewerId = req.user?.id || req.user?.userId;
    const data = await reviewKyc({
      kycId: req.params.id,
      decision: req.body?.decision,
      reviewNotes: req.body?.reviewNotes || "",
      reviewerId,
    });
    return res.json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function chapaWebhookController(req, res) {
  try {
    await processWebhook({
      provider: "chapa",
      signature: req.headers["x-chapa-signature"] || "",
      rawPayload: JSON.stringify(req.body || {}),
      payload: req.body || {},
    });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error);
  }
}

export async function telebirrWebhookController(req, res) {
  try {
    await processWebhook({
      provider: "telebirr",
      signature: req.headers["x-telebirr-signature"] || "",
      rawPayload: JSON.stringify(req.body || {}),
      payload: req.body || {},
    });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error);
  }
}

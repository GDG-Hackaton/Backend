import Donation from "../../models/Donation.js";
import KYCSubmission from "../../models/KYCSubmission.js";
import SchoolNetwork from "../broadcast/SchoolNetwork.js";
import paymentGateway from "../../services/paymentGateway.js";

function normalizeProvider(value) {
  const provider = String(value || "").toLowerCase();
  return ["chapa", "telebirr"].includes(provider) ? provider : "chapa";
}

export async function getFundingOverview() {
  const [totalRaisedRaw, donationCount, organizationsCount, schoolsCount] =
    await Promise.all([
      Donation.aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Donation.countDocuments({ status: { $in: ["initiated", "paid"] } }),
      KYCSubmission.countDocuments({ status: "approved" }),
      SchoolNetwork.countDocuments({ isActive: true }),
    ]);

  return {
    totalRaised: totalRaisedRaw[0]?.total || 0,
    activeDonations: donationCount,
    verifiedOrganizations: organizationsCount,
    activeSchoolNetworks: schoolsCount,
  };
}

export async function getOrganizationDashboard() {
  const [kycPending, kycApproved, recentDonations, topDonors] = await Promise.all([
    KYCSubmission.countDocuments({ status: "pending" }),
    KYCSubmission.countDocuments({ status: "approved" }),
    Donation.find()
      .sort({ createdAt: -1 })
      .limit(8)
      .select("donorType donorName amount currency status paymentProvider createdAt"),
    Donation.aggregate([
      { $match: { status: "paid" } },
      {
        $group: {
          _id: "$donorName",
          total: { $sum: "$amount" },
          donations: { $sum: 1 },
        },
      },
      { $sort: { total: -1 } },
      { $limit: 5 },
    ]),
  ]);

  return { kycPending, kycApproved, recentDonations, topDonors };
}

export function getPaymentProviders() {
  return paymentGateway.getProviderStatus();
}

export async function createDonationIntent(payload) {
  const donorType = payload?.donorType || "individual";
  const donorName = payload?.donorName || "";
  const donorEmail = payload?.donorEmail || "";
  const parsedAmount = Number(payload?.amount);
  const currency = payload?.currency || "ETB";
  const provider = normalizeProvider(payload?.paymentProvider);
  const caseId = payload?.caseId;
  const note = payload?.note;

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    const error = new Error("Valid donation amount is required.");
    error.statusCode = 400;
    throw error;
  }

  const intent = await paymentGateway.createIntent({
    provider,
    amount: parsedAmount,
    currency,
    metadata: { donorType, donorEmail },
  });

  const donation = await Donation.create({
    donorType,
    donorName,
    donorEmail,
    amount: parsedAmount,
    currency,
    paymentProvider: provider,
    paymentReference: intent.reference,
    caseId,
    note,
    status: intent.status === "initiated" ? "initiated" : "failed",
    metadata: {
      source: "reunite-support-dashboard",
      gateway: intent.metadata || {},
    },
  });

  return {
    donationId: donation._id,
    paymentReference: intent.reference,
    paymentProvider: provider,
    paymentUrl: intent.checkoutUrl,
    status: donation.status,
    setupRequired: intent.status === "pending_provider_setup",
  };
}

export async function submitKyc(userId, payload) {
  const { organizationName, organizationType, contactEmail, contactPhone, registrationId } =
    payload || {};
  if (!organizationName || !contactEmail) {
    const error = new Error("Organization name and contact email are required.");
    error.statusCode = 400;
    throw error;
  }

  const existing = await KYCSubmission.findOne({ userId }).sort({ createdAt: -1 });
  if (existing?.status === "pending") {
    const error = new Error("You already have a pending KYC request.");
    error.statusCode = 409;
    throw error;
  }

  return KYCSubmission.create({
    userId,
    organizationName,
    organizationType,
    contactEmail,
    contactPhone,
    registrationId,
    status: "pending",
  });
}

export async function getMyKyc(userId) {
  return KYCSubmission.findOne({ userId }).sort({ createdAt: -1 });
}

export async function getPendingKyc() {
  return KYCSubmission.find({ status: "pending" }).sort({ createdAt: 1 }).limit(100);
}

export async function reviewKyc({ kycId, decision, reviewNotes, reviewerId }) {
  if (!["approved", "rejected"].includes(decision)) {
    const error = new Error("Decision must be approved or rejected");
    error.statusCode = 400;
    throw error;
  }

  const record = await KYCSubmission.findById(kycId);
  if (!record) {
    const error = new Error("KYC record not found");
    error.statusCode = 404;
    throw error;
  }
  if (record.status !== "pending") {
    const error = new Error("Only pending KYC records can be reviewed");
    error.statusCode = 409;
    throw error;
  }

  record.status = decision;
  record.reviewNotes = reviewNotes || "";
  record.reviewedBy = reviewerId;
  record.reviewedAt = new Date();
  record.reviewHistory = record.reviewHistory || [];
  record.reviewHistory.push({
    decision,
    notes: reviewNotes || "",
    reviewedBy: reviewerId,
    reviewedAt: new Date(),
  });
  await record.save();
  return record;
}

export async function processWebhook({ provider, signature, rawPayload, payload }) {
  if (!paymentGateway.verifyWebhookSignature(provider, rawPayload, String(signature || ""))) {
    const error = new Error("Invalid webhook signature");
    error.statusCode = 401;
    throw error;
  }

  const reference =
    provider === "chapa"
      ? payload?.tx_ref || payload?.reference
      : payload?.outTradeNo || payload?.reference;
  if (!reference) {
    const error = new Error("Missing reference");
    error.statusCode = 400;
    throw error;
  }

  const donation = await Donation.findOne({ paymentReference: reference });
  if (!donation) {
    const error = new Error("Donation not found");
    error.statusCode = 404;
    throw error;
  }

  // Idempotent update: keep already-paid records stable.
  if (donation.status !== "paid") {
    donation.status = "paid";
  }

  const providerTransactionId =
    payload?.transaction_id || payload?.transactionId || payload?.biz_content?.transaction_id;
  if (providerTransactionId) {
    donation.providerTransactionId = String(providerTransactionId);
  }
  donation.webhookEvents = donation.webhookEvents || [];
  donation.webhookEvents.push({
    provider,
    receivedAt: new Date(),
    payload,
  });
  donation.metadata = {
    ...(donation.metadata || {}),
    lastWebhookProvider: provider,
    lastWebhookAt: new Date().toISOString(),
  };

  await donation.save();
  return donation;
}

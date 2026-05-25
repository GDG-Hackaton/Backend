import mongoose from "mongoose";
import Case from "./Case.js";
import User from "../users/User.js";
import { generateCaseSummary } from "../ai/geminiHandler.js";
import WeatherRiskService from "../../services/weatherRisk.js";
import TelegramIntegration from "../integrations/telegramBot.js";
import SMSGatewayService from "../../services/smsGateway.js";
import { aiService } from "../../services/aiService.js";
import { predictionService } from "../../services/predictionService.js";
import { metricsService } from "../../services/metricsService.js";
import { logger } from "../../utils/logger.js";
import { broadcastService } from "../../services/broadcastService.js";
import emailService from "../../services/emailService.js";
import { WantedPost } from "../wanted/models/WantedPost.js";

async function resolveRequestUser(req) {
  if (req.user?.id || req.user?.userId) {
    return User.findById(req.user.id || req.user.userId);
  }

  if (req.auth?.id) {
    return User.findById(req.auth.id);
  }

  if (req.auth?.user) {
    return req.auth.user;
  }

  const deviceId = req.headers["x-device-id"] || req.body?.deviceId;
  if (deviceId) {
    return User.findOne({ deviceId });
  }

  return null;
}

function getRequesterId(req) {
  return req.user?.id || req.user?.userId || req.auth?.id || null;
}

function normalizeRole(role) {
  return String(role || "").trim().toUpperCase();
}

function isAdminLikeRole(role) {
  return ["ADMIN", "COORDINATOR"].includes(normalizeRole(role));
}

function isVerifiedVolunteerRole(role) {
  return ["ADMIN", "COORDINATOR", "VERIFIED_VOLUNTEER"].includes(
    normalizeRole(role),
  );
}

async function requireFieldResponder(req, res) {
  const user = await resolveRequestUser(req);

  if (!user) {
    res.status(403).json({
      success: false,
      error: "Sign in to submit this request.",
    });
    return null;
  }

  return user;
}

const buildGoogleMapsLink = (coordinates) => {
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
  const [lng, lat] = coordinates.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps?q=${lat},${lng}`;
};

async function notifyReporter(caseData, { subject, html, smsText }) {
  if (!caseData?.reportedBy?.user) {
    return { email: false, sms: false, skipped: ["reporter_unavailable"] };
  }

  const reporter = await User.findById(caseData.reportedBy.user).lean();
  if (!reporter) {
    return { email: false, sms: false, skipped: ["reporter_not_found"] };
  }

  const results = { email: false, sms: false, skipped: [] };

  if (caseData.notifications?.emailEnabled && caseData.notifications?.emailTo) {
    const emailResult = await emailService.sendEmail({
      to: caseData.notifications.emailTo,
      subject,
      html,
    });
    results.email = Boolean(emailResult?.success);
    if (!results.email) results.skipped.push("email_failed");
  } else {
    results.skipped.push("email_disabled");
  }

  if (caseData.notifications?.smsEnabled && caseData.notifications?.smsPhone && smsText) {
    try {
      const smsResult = await SMSGatewayService.sendSMS(caseData.notifications.smsPhone, smsText);
      results.sms = Boolean(smsResult?.success);
      if (!results.sms) results.skipped.push("sms_failed");
    } catch {
      results.skipped.push("sms_failed");
    }
  } else {
    results.skipped.push("sms_disabled");
  }

  return results;
}

function isPrivacyShieldDue(caseData) {
  if (!caseData?.resolution?.resolvedAt) return false;
  if (caseData?.resolution?.outcome !== "found_safe") return false;
  const cutoffMs = 48 * 60 * 60 * 1000;
  return (
    Date.now() - new Date(caseData.resolution.resolvedAt).getTime() >= cutoffMs
  );
}

async function applyPrivacyShield(caseData) {
  if (!caseData || caseData.privacyShield?.isRedacted || !isPrivacyShieldDue(caseData)) {
    return caseData;
  }

  caseData.person = caseData.person || {};
  caseData.person.name = "Identity protected";
  caseData.person.description =
    "Case resolved. Personal details have been redacted for privacy.";
  caseData.person.imageUrl = null;
  caseData.person.imageData = null;
  caseData.person.embedding = [];
  caseData.person.distinguishingFeatures = [];
  caseData.notifications = caseData.notifications || {};
  caseData.notifications.smsPhone = null;
  caseData.notifications.emailTo = null;
  caseData.privacyShield = {
    isRedacted: true,
    appliedAt: new Date(),
    reason: "Automatic privacy shield after 48 hours",
  };

  await caseData.save();
  return caseData;
}

function summarizeAddress(address = "") {
  const value = String(address || "").trim();
  if (!value) return "Location shared with trusted volunteers only";
  const parts = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts.slice(0, 2).join(", ") : parts[0];
}

async function getCaseAccess(req, caseData) {
  const requesterId = getRequesterId(req);
  const requester = requesterId ? await User.findById(requesterId).lean() : null;
  const isReporter =
    requesterId &&
    caseData?.reportedBy?.user &&
    String(caseData.reportedBy.user) === String(requesterId);

  return {
    requester,
    isReporter,
    isAdmin: isAdminLikeRole(requester?.role || req.user?.role),
    isVerifiedVolunteer: isVerifiedVolunteerRole(
      requester?.role || req.user?.role,
    ),
  };
}

function sanitizeSightingsForViewer(caseObject, access) {
  const canViewExact = access.isAdmin || access.isReporter || access.isVerifiedVolunteer;
  caseObject.sightings = (caseObject.sightings || []).map((sighting) => {
    if (canViewExact) return sighting;
    return {
      ...sighting,
      location: {
        ...(sighting.location || {}),
        coordinates: [],
        address: summarizeAddress(sighting.location?.address),
      },
    };
  });
  return caseObject;
}

function sanitizeResolvedCaseForViewer(caseObject, access) {
  if (access.isAdmin || access.isReporter) return caseObject;
  if (!caseObject.privacyShield?.isRedacted && !isPrivacyShieldDue(caseObject)) {
    return caseObject;
  }

  caseObject.person = {
    ...(caseObject.person || {}),
    name: "Identity protected",
    description: "Case resolved. Personal details are no longer public.",
    imageUrl: null,
    imageData: null,
    embedding: [],
    distinguishingFeatures: [],
  };

  return caseObject;
}

async function serializeCaseForResponse(req, caseData) {
  await applyPrivacyShield(caseData);
  const access = await getCaseAccess(req, caseData);
  let serialized = caseData.toObject ? caseData.toObject() : caseData;
  serialized = sanitizeSightingsForViewer(serialized, access);
  serialized = sanitizeResolvedCaseForViewer(serialized, access);
  return serialized;
}

function finalizeVerificationStatus(caseData) {
  const verifications = caseData.resolution?.verifications || [];
  const hasAdminConfirmation = verifications.some(
    (item) =>
      item.decision === "confirmed" && isAdminLikeRole(item.role),
  );
  const hasReporterConfirmation = verifications.some(
    (item) =>
      item.decision === "confirmed" && normalizeRole(item.role) === "REPORTER",
  );

  if (hasAdminConfirmation && hasReporterConfirmation) {
    caseData.status = "resolved";
    caseData.resolution.verificationStatus = "confirmed";
  } else {
    caseData.status = "pending_verification";
    caseData.resolution.verificationStatus = "pending";
  }
}

function buildCaseExportHtml(caseData) {
  const sightingsRows = (caseData.sightings || [])
    .map(
      (sighting, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${sighting.location?.address || "Unknown"}</td>
          <td>${sighting.description || "No details"}</td>
          <td>${sighting.confidence ?? "-"}</td>
          <td>${sighting.timestamp ? new Date(sighting.timestamp).toLocaleString() : "-"}</td>
        </tr>`,
    )
    .join("");

  return `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <title>Reunite Case Export - ${caseData.caseId}</title>
      <style>
        body { font-family: Arial, sans-serif; margin: 32px; color: #111827; }
        h1, h2 { margin-bottom: 8px; }
        .meta { margin-bottom: 20px; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
        .card { border: 1px solid #d1d5db; border-radius: 12px; padding: 16px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { border: 1px solid #d1d5db; padding: 8px; text-align: left; vertical-align: top; }
        th { background: #f3f4f6; }
      </style>
    </head>
    <body>
      <h1>Reunite Police Export</h1>
      <div class="meta">
        <div><strong>Case ID:</strong> ${caseData.caseId}</div>
        <div><strong>Status:</strong> ${caseData.status}</div>
        <div><strong>Priority:</strong> ${caseData.priority?.level || "UNKNOWN"} (${caseData.priority?.score ?? "-"})</div>
        <div><strong>Generated:</strong> ${new Date().toLocaleString()}</div>
      </div>
      <div class="grid">
        <div class="card">
          <h2>Missing Person</h2>
          <div><strong>Name:</strong> ${caseData.person?.name || "Unknown"}</div>
          <div><strong>Age:</strong> ${caseData.person?.age ?? "Unknown"}</div>
          <div><strong>Gender:</strong> ${caseData.person?.gender || "Unknown"}</div>
          <div><strong>Clothing:</strong> ${(caseData.person?.clothing || []).join(", ") || "None recorded"}</div>
          <div><strong>Description:</strong> ${caseData.person?.description || "None recorded"}</div>
        </div>
        <div class="card">
          <h2>Last Seen</h2>
          <div><strong>Address:</strong> ${caseData.lastSeen?.location?.address || "Unknown"}</div>
          <div><strong>Coordinates:</strong> ${(caseData.lastSeen?.location?.coordinates || []).join(", ") || "Unavailable"}</div>
          <div><strong>Timestamp:</strong> ${caseData.lastSeen?.timestamp ? new Date(caseData.lastSeen.timestamp).toLocaleString() : "Unknown"}</div>
          <div><strong>Weather Risk:</strong> ${caseData.weatherRisk?.level || "Unknown"}</div>
        </div>
      </div>
      <div class="card">
        <h2>Sightings</h2>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Location</th>
              <th>Description</th>
              <th>Confidence</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>${sightingsRows || '<tr><td colspan="5">No sightings submitted.</td></tr>'}</tbody>
        </table>
      </div>
    </body>
  </html>`;
}

function getMonthRange(offset = 0) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

async function buildPlatformImpactStats() {
  const [
    totalCases,
    activeCases,
    reunitedCases,
    totalWantedPosts,
    activeWantedPosts,
    reconnectedWantedPosts,
    wantedCountries,
    currentMonthCases,
    previousMonthCases,
    currentMonthWantedPosts,
    previousMonthWantedPosts,
  ] = await Promise.all([
    Case.countDocuments(),
    Case.countDocuments({ status: "active" }),
    Case.countDocuments({
      status: "resolved",
      "resolution.outcome": "found_safe",
    }),
    WantedPost.countDocuments(),
    WantedPost.countDocuments({ status: "active" }),
    WantedPost.countDocuments({ status: "reconnected" }),
    WantedPost.distinct("country", { country: { $exists: true, $nin: ["", null] } }),
    Case.countDocuments({
      createdAt: {
        $gte: getMonthRange(0).start,
        $lt: getMonthRange(0).end,
      },
    }),
    Case.countDocuments({
      createdAt: {
        $gte: getMonthRange(-1).start,
        $lt: getMonthRange(-1).end,
      },
    }),
    WantedPost.countDocuments({
      createdAt: {
        $gte: getMonthRange(0).start,
        $lt: getMonthRange(0).end,
      },
    }),
    WantedPost.countDocuments({
      createdAt: {
        $gte: getMonthRange(-1).start,
        $lt: getMonthRange(-1).end,
      },
    }),
  ]);

  const reunited = reunitedCases + reconnectedWantedPosts;
  const activeSearches = activeCases + activeWantedPosts;
  const totalReports = totalCases + totalWantedPosts;
  const countries = new Set(
    wantedCountries
      .map((country) => String(country || "").trim())
      .filter(Boolean),
  );

  if (totalCases > 0) {
    countries.add("Ethiopia");
  }

  const currentMonthTotal = currentMonthCases + currentMonthWantedPosts;
  const previousMonthTotal = previousMonthCases + previousMonthWantedPosts;
  const monthlyGrowth =
    previousMonthTotal > 0
      ? Math.round(((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100)
      : currentMonthTotal > 0
        ? 100
        : 0;

  return {
    reunited,
    activeSearches,
    activePosts: activeSearches,
    countries: countries.size,
    successRate: totalReports > 0 ? Math.round((reunited / totalReports) * 100) : 0,
    monthlyGrowth,
  };
}

function generateBroadcastMessage(caseData, weatherAlert, language = "en") {
  const person = caseData.person || {};

  let message = `🚨 MISSING PERSON ALERT 🚨\n\n`;
  message += `Name: ${person.name || "Unknown"}\n`;
  message += `Age: ${person.age || "Unknown"}\n`;
  message += `Location: ${caseData.lastSeen?.address || "Unknown"}\n`;
  message += `Description: ${person.description || caseData.description || "No description"}\n`;

  if (person.clothing && person.clothing.length > 0) {
    message += `Clothing: ${person.clothing.join(", ")}\n`;
  }

  message += `\nCase ID: ${caseData.caseId}\n`;
  message += `Priority: ${caseData.priority?.level || "MEDIUM"}\n`;

  if (weatherAlert) {
    message += `\n⚠️ Weather Alert: ${weatherAlert}\n`;
  }

  message += `\nPlease share and help find this person. Contact authorities if you have information.`;

  return message;
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveTimestamp(value) {
  if (!value) return new Date();
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? new Date() : timestamp;
}

function resolveCoordinates(value) {
  if (!value) return [];
  if (Array.isArray(value) && value.length === 2) {
    const [first, second] = value.map(Number);
    if (Number.isFinite(first) && Number.isFinite(second)) {
      return [first, second];
    }
  }

  if (typeof value === "string") {
    const parts = value
      .split(/[,\s]+/)
      .map(Number)
      .filter(Number.isFinite);
    if (parts.length === 2) {
      return parts;
    }
  }

  return [];
}

function buildCaseFromReport(req) {
  const body = req.body || {};
  const reportData = {
    person: {
      name: body.missingPersonName || body.name || "Unknown",
      age: body.age ? Number(body.age) : undefined,
      description: body.description,
      gender: body.gender || "unknown",
      clothing: body.clothing
        ? String(body.clothing)
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
        : [],
    },
    lastSeen: {
      location: {
        type: "Point",
        coordinates: resolveCoordinates(body.lastSeenCoordinates),
        address: body.lastSeenLocation || body.lastSeenAddress || "Unknown",
      },
      timestamp: resolveTimestamp(body.lastSeenDate),
    },
    source: {
      type: "web",
      channel: "report_form",
      from: body.reporterName,
      originalText: body.description,
      contact: body.reporterPhone,
      relation: body.reporterRelation,
    },
    aiData: {
      summary: body.description,
    },
  };

  if (req.files?.length) {
    const firstPhoto = req.files[0];
    const imageData = firstPhoto.buffer.toString("base64");
    reportData.person.imageData = `data:${firstPhoto.mimetype};base64,${imageData}`;
  }

  return reportData;
}

async function enrichCaseImageData(caseData) {
  if (!caseData?.person) return;

  const imageInput = caseData.person.imageData
    ? { imageDataBase64: caseData.person.imageData }
    : caseData.person.imageUrl
      ? { imageUrl: caseData.person.imageUrl }
      : null;

  if (!imageInput) return;

  try {
    const [analysisResult, embeddingResult] = await Promise.allSettled([
      aiService.analyzeFace(imageInput),
      aiService.getEmbedding(imageInput),
    ]);

    if (analysisResult.status === "fulfilled" && analysisResult.value) {
      const analysis = analysisResult.value;
      if (
        typeof analysis.age === "number" &&
        (caseData.person.age === undefined || caseData.person.age === null)
      ) {
        caseData.person.age = analysis.age;
      }
      if (analysis.gender) {
        const gender = String(analysis.gender).toLowerCase();
        if (gender.startsWith("m")) caseData.person.gender = "male";
        else if (gender.startsWith("f")) caseData.person.gender = "female";
        else caseData.person.gender = "unknown";
      }
      caseData.aiData = caseData.aiData || {};
      if (typeof analysis.face_confidence === "number") {
        caseData.aiData.confidenceScore = Math.round(
          analysis.face_confidence * 100,
        );
      }
      caseData.aiData.extractionService =
        caseData.aiData.extractionService || "face-analysis";
    }

    if (embeddingResult.status === "fulfilled" && embeddingResult.value) {
      const embedding =
        embeddingResult.value.embedding ||
        embeddingResult.value?.data?.embedding;
      if (Array.isArray(embedding) && embedding.length > 0) {
        caseData.person.embedding = embedding;
        caseData.person.embeddingModel =
          embeddingResult.value.model || "Facenet512";
      }
    }
  } catch (error) {
    logger.warn("Enrich case image data failed:", { message: error.message });
  }
}

export const createCase = async (req, res) => {
  try {
    // Enforce sign-in for real-world submissions
    const user = await requireFieldResponder(req, res);
    if (!user) return;

    const caseData =
      req.files?.length ||
      req.body?.missingPersonName ||
      req.body?.lastSeenLocation
        ? buildCaseFromReport(req)
        : req.body;

    let smsResult = null;
    let weatherAlert = null;

    // Check if reporter wants SMS notifications
    const requestedSmsPhone = req.body.smsPhone;
    const smsPhone = requestedSmsPhone || req.body.reporterPhone;
    if (smsPhone) {
      const validation = SMSGatewayService.validatePhoneNumber(smsPhone);
      if (validation.valid) {
        caseData.notifications = {
          smsEnabled: true,
          smsPhone: validation.number,
          smsProvider: "ethiotelecom",
        };
      } else if (requestedSmsPhone) {
        return res.status(400).json({
          success: false,
          error: validation.error,
        });
      }
    }
    // Enrich face image data with AI analysis and embeddings when available
    await enrichCaseImageData(caseData);

    // Generate AI summary if not provided
    if (!caseData.aiData?.summary && caseData.person) {
      try {
        const summary = await generateCaseSummary(caseData);
        caseData.aiData = caseData.aiData || {};
        caseData.aiData.summary = summary;
      } catch (error) {
        console.warn("AI summary generation failed:", error.message);
      }
    }

    // Add reporter info
    caseData.reportedBy = {
      // Prefer the authenticated user's deviceId if present; fall back to stable ID
      user: user._id,
      deviceId: user.deviceId || String(user._id),
      trustScore: user.trustScore.value,
    };

    // Default notification channels for the reporter (can be changed later)
    caseData.notifications = caseData.notifications || {};
    if (user.email) {
      caseData.notifications.emailEnabled = true;
      caseData.notifications.emailTo = user.email;
    }

    // Create case
    const newCase = new Case(caseData);
    await newCase.save();
    metricsService.recordCaseCreated(
      newCase.priority?.level?.toLowerCase?.() || "medium",
    );

    // Send SMS confirmation if requested
    if (caseData.notifications?.smsEnabled) {
      smsResult = await SMSGatewayService.sendCaseConfirmation(
        caseData.notifications.smsPhone,
        newCase,
      );

      if (smsResult.success) {
        newCase.notifications.lastSMSAt = new Date();
        newCase.notifications.smsCount = 1;
        await newCase.save();
      }
    }

    // Create a live alert for high priority cases
    if (newCase.priority?.level === "HIGH") {
      global.alertSystem?.createAlert("NEW_HIGH_PRIORITY_CASE", {
        caseId: newCase.caseId,
        caseData: newCase,
      });
    }

    // Format weather alert if risk is elevated
    const weatherRisk = newCase.weatherRisk || newCase.priority?.weatherRisk;
    if (
      weatherRisk &&
      weatherRisk.riskLevel &&
      weatherRisk.riskLevel !== "MINIMAL"
    ) {
      weatherAlert = WeatherRiskService.formatWeatherAlert(weatherRisk);
    }

    // Best-effort async broadcast should not fail case creation
    try {
      await TelegramIntegration.broadcastCase(newCase, weatherAlert);

      // Also broadcast to SMS recipients if configured
      const broadcastMessage = generateBroadcastMessage(
        newCase,
        weatherAlert,
        "en",
      );

      // Broadcast to SMS recipients
      try {
        await broadcastService.broadcastMessage(
          "sms",
          broadcastMessage,
          newCase.caseId,
          "en",
        );
      } catch (smsError) {
        console.warn("SMS broadcast failed:", smsError.message);
      }
    } catch (broadcastError) {
      console.warn("Broadcast failed:", broadcastError.message);
    }

    if (global.matchingEngine?.findMatches) {
      global.matchingEngine.findMatches(newCase.caseId).catch((error) => {
        logger.warn("Auto matching failed", {
          caseId: newCase.caseId,
          message: error.message,
        });
      });
    }

    // Add to user's reports
    user.reports.push({
      caseId: newCase.caseId,
      createdAt: new Date(),
    });
    await user.save();

    res.status(201).json({
      success: true,
      data: {
        ...newCase.toObject(),
        weatherAlert,
        smsStatus: smsResult,
      },
      message: "Case created successfully",
    });
  } catch (error) {
    console.error("Create case error:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Get all cases with filters
export const getAllCases = async (req, res) => {
  try {
    const { status, priority, limit = 50, page = 1 } = req.query;

    const query = {};
    if (status) query.status = status;
    if (priority) query["priority.level"] = priority;

    const skip = (page - 1) * limit;

    const cases = await Case.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip);

    const total = await Case.countDocuments(query);

    res.json({
      success: true,
      data: await Promise.all(
        cases.map((caseData) => serializeCaseForResponse(req, caseData)),
      ),
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Get single case by ID
export const getCaseById = async (req, res) => {
  try {
    const { id } = req.params;
    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ caseId: id }, { _id: id }] }
      : { caseId: id };

    const caseData = await Case.findOne(query);

    if (!caseData) {
      return res.status(404).json({
        success: false,
        error: "Case not found",
      });
    }

    res.json({
      success: true,
      data: caseData,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Update case
export const updateCase = async (req, res) => {
  try {
    const updates = req.body;
    const { id } = req.params;
    delete updates._id;
    delete updates.caseId;

    if (updates.person?.imageUrl) {
      await enrichCaseImageData(updates);
    }

    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ caseId: id }, { _id: id }] }
      : { caseId: id };

    const caseData = await Case.findOne(query);

    if (!caseData) {
      return res.status(404).json({
        success: false,
        error: "Case not found",
      });
    }

    caseData.set(updates);
    await caseData.save();

    res.json({
      success: true,
      data: await serializeCaseForResponse(req, caseData),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Add sighting to case
export const addSighting = async (req, res) => {
  try {
    const { location, description, clothing, confidence } = req.body;
    const { id } = req.params;
    const user = await requireFieldResponder(req, res);
    if (!user) return;

    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ caseId: id }, { _id: id }] }
      : { caseId: id };

    const caseData = await Case.findOne(query);

    if (!caseData) {
      return res.status(404).json({
        success: false,
        error: "Case not found",
      });
    }

    const sighting = {
      location: {
        type: "Point",
        coordinates: location.coordinates,
        address: location.address,
      },
      description,
      clothing,
      confidence,
      reportedBy: user._id,
      timestamp: new Date(),
    };

    await caseData.addSighting(sighting);

    // Update user trust score (sightings increase trust)
    await user.updateTrustScore(true);

    // Notify nearby volunteers and case followers
    global.alertSystem?.createAlert("SIGHTING_CONFIRMED", {
      caseId: caseData.caseId,
      sighting,
    });

    // Notify reporter (email/SMS) with map link + details
    try {
      const mapLink = buildGoogleMapsLink(sighting.location.coordinates);
      const subject = `Update: New sighting for ${caseData.person?.name || "your case"} (${caseData.caseId})`;
      const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2 style="margin: 0 0 12px;">New sighting reported</h2>
          <p><b>Case:</b> ${caseData.person?.name || "Unknown"} • <code>${caseData.caseId}</code></p>
          <p><b>Location:</b> ${sighting.location.address || "Unknown"}</p>
          <p><b>Description:</b> ${sighting.description || "—"}</p>
          <p><b>Confidence:</b> ${sighting.confidence ?? "—"}%</p>
          ${mapLink ? `<p><a href="${mapLink}">Open map location</a></p>` : ""}
          <p style="color:#6b7280;font-size:12px;margin-top:16px;">Reunite case updates</p>
        </div>
      `;
      const smsText = mapLink
        ? `Reunite update (${caseData.caseId}): New sighting at ${sighting.location.address || "location"}. Map: ${mapLink}`
        : `Reunite update (${caseData.caseId}): New sighting at ${sighting.location.address || "location"}.`;
      await notifyReporter(caseData, { subject, html, smsText });
    } catch (error) {
      logger.warn("Reporter notification failed (sighting)", {
        caseId: caseData.caseId,
        message: error.message,
      });
    }

    res.json({
      success: true,
      data: caseData,
      message: "Sighting added successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Resolve case
export const resolveCase = async (req, res) => {
  try {
    const { outcome, notes } = req.body;
    const actor = await resolveRequestUser(req);

    const caseData = await Case.findOne({ caseId: req.params.id });
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    caseData.status = "pending_verification";
    caseData.resolution = {
      ...(caseData.resolution || {}),
      outcome,
      notes,
      resolvedAt: new Date(),
      resolvedBy: actor?._id ? String(actor._id) : "system",
      verificationStatus: "pending",
      verifications: [
        {
          byUser: actor?._id,
          role: normalizeRole(actor?.role) || "ADMIN",
          decision: "confirmed",
          notes: notes || "Initial case resolution recorded",
          timestamp: new Date(),
        },
      ],
    };
    finalizeVerificationStatus(caseData);
    await caseData.save();
    metricsService.recordCaseResolved();

    // Record outcome for future prediction improvements
    const resolutionHours =
      (Date.now() - new Date(caseData.createdAt).getTime()) / (1000 * 60 * 60);
    predictionService.recordOutcome(caseData, outcome, resolutionHours);

    // Emit a resolution alert
    global.alertSystem?.createAlert("CASE_RESOLVED", {
      caseId: caseData.caseId,
      outcome,
    });

    // Send SMS notification if found safe
    if (outcome === "found_safe" && caseData.notifications?.smsEnabled) {
      await SMSGatewayService.sendFoundNotification(
        caseData.notifications.smsPhone,
        caseData.caseId,
        caseData.person?.name,
      );
    }

    // Notify reporter (email/SMS) about resolution
    try {
      const subject = `Resolved: ${caseData.person?.name || "Case"} (${caseData.caseId})`;
      const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2 style="margin: 0 0 12px;">Case resolved</h2>
          <p><b>Case:</b> ${caseData.person?.name || "Unknown"} • <code>${caseData.caseId}</code></p>
          <p><b>Outcome:</b> ${String(outcome || "resolved").replaceAll("_", " ")}</p>
          <p><b>Notes:</b> ${notes || "—"}</p>
          <p style="color:#6b7280;font-size:12px;margin-top:16px;">Reunite case updates</p>
        </div>
      `;
      const smsText = `Reunite update (${caseData.caseId}): Case resolved (${String(outcome || "resolved").replaceAll("_", " ")}).`;
      await notifyReporter(caseData, { subject, html, smsText });
    } catch (error) {
      logger.warn("Reporter notification failed (resolved)", {
        caseId: caseData.caseId,
        message: error.message,
      });
    }

    res.json({
      success: true,
      data: await serializeCaseForResponse(req, caseData),
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const verifyCaseResolution = async (req, res) => {
  try {
    const { decision = "confirmed", notes = "" } = req.body || {};
    const actor = await resolveRequestUser(req);
    if (!actor) {
      return res.status(403).json({ success: false, error: "Sign in required" });
    }

    const caseData = await Case.findOne({ caseId: req.params.id });
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const access = await getCaseAccess(req, caseData);
    if (!access.isAdmin && !access.isReporter) {
      return res.status(403).json({ success: false, error: "Forbidden" });
    }

    caseData.resolution = caseData.resolution || {};
    caseData.resolution.verifications = caseData.resolution.verifications || [];

    const verificationEntry = {
      byUser: actor._id,
      role: access.isReporter ? "REPORTER" : normalizeRole(actor.role),
      decision,
      notes,
      timestamp: new Date(),
    };

    const existingIndex = caseData.resolution.verifications.findIndex(
      (item) => String(item.byUser) === String(actor._id),
    );
    if (existingIndex >= 0) {
      caseData.resolution.verifications[existingIndex] = verificationEntry;
    } else {
      caseData.resolution.verifications.push(verificationEntry);
    }

    if (decision === "rejected") {
      caseData.resolution.verificationStatus = "rejected";
      caseData.status = "active";
    } else {
      finalizeVerificationStatus(caseData);
    }

    await caseData.save();

    return res.json({
      success: true,
      data: await serializeCaseForResponse(req, caseData),
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const updateCaseNotifications = async (req, res) => {
  try {
    const { id } = req.params;
    const { emailEnabled, smsEnabled, smsPhone } = req.body || {};

    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ caseId: id }, { _id: id }] }
      : { caseId: id };

    const caseData = await Case.findOne(query);
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const requesterId = getRequesterId(req);
    const isOwner =
      requesterId &&
      caseData.reportedBy?.user &&
      String(caseData.reportedBy.user) === String(requesterId);
    const requester = requesterId ? await User.findById(requesterId).lean() : null;
    const isAdmin = requester?.role === "ADMIN" || requester?.role === "COORDINATOR";

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, error: "Forbidden" });
    }

    caseData.notifications = caseData.notifications || {};

    if (typeof emailEnabled === "boolean") {
      caseData.notifications.emailEnabled = emailEnabled;
      if (emailEnabled && requester?.email) {
        caseData.notifications.emailTo = requester.email;
      }
    }

    if (typeof smsEnabled === "boolean") {
      caseData.notifications.smsEnabled = smsEnabled;
    }

    if (typeof smsPhone === "string" && smsPhone.trim()) {
      const validation = SMSGatewayService.validatePhoneNumber(smsPhone.trim());
      if (validation.valid) {
        caseData.notifications.smsPhone = validation.number;
      } else {
        return res.status(400).json({ success: false, error: validation.error });
      }
    }

    await caseData.save();

    return res.json({
      success: true,
      data: {
        notifications: caseData.notifications,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

// Get nearby cases
export const getNearbyCases = async (req, res) => {
  try {
    const { lat, lng, radius = 2000 } = req.query;
    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    const maxDistance = parseInt(radius, 10);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return res
        .status(400)
        .json({ success: false, error: "Location required" });
    }

    const cases = await Case.find({
      status: "active",
      "lastSeen.location": {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [longitude, latitude],
          },
          $maxDistance: Number.isFinite(maxDistance) ? maxDistance : 2000,
        },
      },
    })
      .limit(10)
      .select("caseId person priority lastSeen aiData");

    res.json({
      success: true,
      data: await Promise.all(
        cases.map((caseData) => serializeCaseForResponse(req, caseData)),
      ),
      count: cases.length,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const quickSight = async (req, res) => {
  try {
    const body = req.body || {};
    const rawLocation = body.location || {};
    const lat = Number(rawLocation.lat ?? rawLocation.latitude ?? body.lat);
    const lng = Number(rawLocation.lng ?? rawLocation.longitude ?? body.lng);
    const address =
      rawLocation.address || body.address || body.locationAddress || undefined;
    const description = typeof body.description === "string" ? body.description : "";
    const confidenceValue = Number(body.confidence);
    const confidence =
      Number.isFinite(confidenceValue) && confidenceValue >= 0 && confidenceValue <= 100
        ? confidenceValue
        : 60;
    const clothing = Array.isArray(body.clothing)
      ? body.clothing.filter(Boolean)
      : typeof body.clothing === "string"
        ? body.clothing
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    const targetCaseId = typeof body.caseId === "string" ? body.caseId.trim() : "";

    const user = await requireFieldResponder(req, res);
    if (!user) return;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({
        success: false,
        error: "Valid lat/lng location is required",
      });
    }

    let targetCase = null;
    if (targetCaseId) {
      targetCase = await Case.findOne({
        status: "active",
        $or: [{ caseId: targetCaseId }, { _id: targetCaseId }],
      });
    }

    // Find nearby active cases when target case is not explicitly provided
    if (!targetCase) {
      const nearbyCases = await Case.find({
        status: "active",
        "lastSeen.location": {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [lng, lat],
            },
            $maxDistance: 500, // 500 meters
          },
        },
      }).limit(3);

      if (nearbyCases.length === 0) {
        return res.json({
          success: true,
          message: "Sighting recorded, no nearby active cases",
        });
      }

      // Add sighting to the most likely case
      targetCase = nearbyCases[0];
    }

    targetCase.sightings.push({
      location: {
        type: "Point",
        coordinates: [lng, lat],
        address,
      },
      description,
      clothing,
      timestamp: new Date(),
      confidence,
      reportedBy: user._id,
    });

    await targetCase.save();

    // Notify reporter for quick sighting as well
    try {
      const lastSighting = targetCase.sightings[targetCase.sightings.length - 1];
      const mapLink = buildGoogleMapsLink(lastSighting.location.coordinates);
      const subject = `Update: New nearby sighting for ${targetCase.person?.name || "your case"} (${targetCase.caseId})`;
      const html = `
        <div style="font-family: Arial, sans-serif; line-height: 1.5;">
          <h2 style="margin: 0 0 12px;">New sighting reported</h2>
          <p><b>Case:</b> ${targetCase.person?.name || "Unknown"} • <code>${targetCase.caseId}</code></p>
          <p><b>Location:</b> ${address || "Unknown"}</p>
          <p><b>Description:</b> ${description || "—"}</p>
          <p><b>Confidence:</b> ${confidence}%</p>
          <p><b>Clothing:</b> ${clothing.length ? clothing.join(", ") : "—"}</p>
          ${mapLink ? `<p><a href="${mapLink}">Open map location</a></p>` : ""}
          <p style="color:#6b7280;font-size:12px;margin-top:16px;">Reunite case updates</p>
        </div>
      `;
      const smsText = mapLink
        ? `Reunite update (${targetCase.caseId}): New sighting at ${address || "location"}. Map: ${mapLink}`
        : `Reunite update (${targetCase.caseId}): New sighting at ${address || "location"}.`;
      await notifyReporter(targetCase, { subject, html, smsText });
    } catch (error) {
      logger.warn("Reporter notification failed (quick sighting)", {
        caseId: targetCase.caseId,
        message: error.message,
      });
    }

    res.json({
      success: true,
      message: `Sighting added to case ${targetCase.caseId}`,
      caseId: targetCase.caseId,
      data: {
        caseId: targetCase.caseId,
        confidence,
        location: { lat, lng, address: address || null },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// Get high priority cases
export const getHighPriorityCases = async (req, res) => {
  try {
    const cases = await Case.getActiveHighPriority();

    res.json({
      success: true,
      data: await Promise.all(
        cases.map((caseData) => serializeCaseForResponse(req, caseData)),
      ),
      count: cases.length,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Search cases
export const searchCases = async (req, res) => {
  try {
    const { q, status } = req.query;

    if (!q) {
      return res.status(400).json({
        success: false,
        error: "Search query required",
      });
    }

    const escapedQ = escapeRegex(q);

    const query = {
      $and: [
        {
          $or: [
            { "person.name": { $regex: escapedQ, $options: "i" } },
            { "person.description": { $regex: escapedQ, $options: "i" } },
            { caseId: { $regex: escapedQ, $options: "i" } },
            { "lastSeen.location.address": { $regex: escapedQ, $options: "i" } },
          ],
        },
      ],
    };

    if (status) {
      query.$and.push({ status });
    }

    const cases = await Case.find(query).sort({ createdAt: -1 }).limit(20);

    res.json({
      success: true,
      data: await Promise.all(
        cases.map((caseData) => serializeCaseForResponse(req, caseData)),
      ),
      count: cases.length,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

// Get case statistics
export const getCaseStats = async (req, res) => {
  try {
    const stats = await Case.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          highPriority: {
            $sum: {
              $cond: [{ $eq: ["$priority.level", "HIGH"] }, 1, 0],
            },
          },
        },
      },
    ]);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayCases = await Case.countDocuments({
      createdAt: { $gte: today },
    });

    res.json({
      success: true,
      data: {
        byStatus: stats,
        today: todayCases,
        total: await Case.countDocuments(),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

export const getPlatformImpactStats = async (req, res) => {
  try {
    const stats = await buildPlatformImpactStats();
    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

export const exportCase = async (req, res) => {
  try {
    const caseData = await Case.findOne({ caseId: req.params.id });
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const access = await getCaseAccess(req, caseData);
    if (!access.isAdmin && !access.isReporter) {
      return res.status(403).json({ success: false, error: "Forbidden" });
    }

    const html = buildCaseExportHtml(caseData.toObject());
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${caseData.caseId}-police-export.html"`,
    );
    return res.send(html);
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const sendSMSUpdate = async (req, res) => {
  try {
    const { caseId } = req.params;
    const { phone, message } = req.body;

    const caseData = await Case.findOne({ caseId });
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const targetPhone = phone || caseData.notifications?.smsPhone;
    if (!targetPhone) {
      return res
        .status(400)
        .json({ success: false, error: "No phone number provided" });
    }

    const result = await SMSGatewayService.sendCaseUpdate(
      targetPhone,
      caseId,
      message,
    );

    if (result.success) {
      caseData.notifications = caseData.notifications || {};
      caseData.notifications.lastSMSAt = new Date();
      caseData.notifications.smsCount = (caseData.notifications.smsCount || 0) + 1;
      await caseData.save();
    }

    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const getPendingVerificationCases = async (req, res) => {
  try {
    const cases = await Case.find({
      status: "pending_verification",
      "source.type": { $in: ["telegram", "social"] },
    })
      .sort({ createdAt: -1 })
      .limit(50);

    res.json({
      success: true,
      data: cases,
      count: cases.length,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

export const reviewPendingCase = async (req, res) => {
  try {
    const { id } = req.params;
    const { decision, notes } = req.body || {};
    if (!["approve", "reject"].includes(decision)) {
      return res
        .status(400)
        .json({ success: false, error: "Decision must be approve or reject" });
    }

    const query = mongoose.Types.ObjectId.isValid(id)
      ? { $or: [{ caseId: id }, { _id: id }] }
      : { caseId: id };
    const caseData = await Case.findOne(query);
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    if (decision === "approve") {
      caseData.status = "active";
      caseData.resolution = undefined;
      await caseData.save();
      try {
        await TelegramIntegration.broadcastCase(caseData);
      } catch (error) {
        logger.warn("Telegram broadcast after approval failed", {
          caseId: caseData.caseId,
          message: error.message,
        });
      }
    } else {
      caseData.status = "archived";
      caseData.resolution = {
        outcome: "false_report",
        notes: notes || "Rejected by admin moderation",
        resolvedAt: new Date(),
      };
      await caseData.save();
    }

    return res.json({
      success: true,
      data: caseData,
      message: decision === "approve" ? "Case approved" : "Case rejected",
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

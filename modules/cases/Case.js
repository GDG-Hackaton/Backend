import mongoose from "mongoose";

const sightingSchema = new mongoose.Schema({
  location: {
    type: { type: String, default: "Point" },
    coordinates: [Number],
    address: String,
  },
  timestamp: { type: Date, default: Date.now },
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  confidence: { type: Number, min: 0, max: 100 },
  description: String,
  clothing: [String],
  imageUrl: String,
});

const volunteerAssignmentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  zone: {
    coordinates: [[Number]],
    priority: { type: String, enum: ["HIGH", "MEDIUM", "LOW"] },
  },
  status: {
    type: String,
    enum: ["assigned", "searching", "completed", "cancelled"],
    default: "assigned",
  },
  assignedAt: { type: Date, default: Date.now },
  completedAt: Date,
  notes: String,
});

const caseSchema = new mongoose.Schema({
  caseId: {
    type: String,
    unique: true,
    required: true,
    default: () =>
      `CASE-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
  },

  person: {
    name: { type: String, default: "Unknown" },
    age: Number,
    gender: {
      type: String,
      enum: ["male", "female", "unknown"],
      default: "unknown",
    },
    clothing: [String],
    description: String,
    distinguishingFeatures: [String],
    imageUrl: String,
    imageData: String,
    embedding: [Number],
    embeddingModel: String,
    possibleDestinations: [String],
  },

  status: {
    type: String,
    enum: [
      "active",
      "resolved",
      "archived",
      "legacy",
      "merged",
      "pending_verification",
    ],
    default: "active",
  },

  priority: {
    level: { type: String, enum: ["HIGH", "MEDIUM", "LOW"], default: "MEDIUM" },
    score: { type: Number, min: 0, max: 100 },
    factors: [String],
  },

  lastSeen: {
    location: {
      type: { type: String, default: "Point" },
      coordinates: { type: [Number], default: [0, 0] },
      address: String,
    },
    timestamp: { type: Date, default: Date.now },
  },

  sightings: [sightingSchema],

  reportedBy: {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    deviceId: String,
    trustScore: { type: Number, default: 50 },
  },

  assignedVolunteers: [volunteerAssignmentSchema],

  aiData: {
    summary: String,
    confidenceScore: { type: Number, min: 0, max: 100 },
    extractionService: String,
    extractedData: mongoose.Schema.Types.Mixed, 
    priorityFactors: [String],
    searchStrategy: {
      primaryZone: String,
      secondaryZones: [String],
      searchRadius: Number,
      recommendedActions: [String],
    },
  },

  matching: {
    potentialMatches: [
      {
        caseId: String,
        score: Number,
        reasons: [String],
      },
    ],
    lastMatched: Date,
  },
  weatherRisk: {
    score: Number,
    level: String,
    factors: [String],
    details: [String],
    weather: {
      temp: Number,
      feelsLike: Number,
      humidity: Number,
      description: String,
      icon: String,
      windSpeed: Number,
      visibility: Number,
      isNight: Boolean,
      location: String,
    },
    boost: Number,
  },
  notifications: {
    smsEnabled: { type: Boolean, default: false },
    smsPhone: String,
    smsProvider: { type: String, default: "ethiotelecom" },
    lastSMSAt: Date,
    smsCount: { type: Number, default: 0 },
    emailEnabled: { type: Boolean, default: false },
    emailTo: String,
  },
  source: {
    type: {
      type: String,
      enum: ["web", "telegram", "whatsapp", "sms", "social", "manual"],
      default: "web",
    },
    url: String,
    channel: String,
    from: String,
    originalText: String,
  },

  resolution: {
    resolvedAt: Date,
    resolvedBy: String,
    outcome: {
      type: String,
      enum: [
        "found_safe",
        "found_deceased",
        "false_report",
        "duplicate",
        "case_closed",
      ],
    },
    verificationMethod: String,
    locationFound: String,
    notes: String,
  },

  mergedFrom: [{ type: String }],
  mergedTo: String,

  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

caseSchema.pre("save", function () {
  this.updatedAt = new Date();

  if (!this.caseId) {
    this.caseId = `CASE-${new Date().getDay()}-${Math.random().toString(36).substr(2, 4).toUpperCase()}`;
  }

  if (!this.priority.score) {
    this.priority = calculatePriority(this);
  }
});

// Helper function to calculate priority
function calculatePriority(caseData) {
  let score = 50;
  const factors = [];

  // Age factors
  if (caseData.person.age) {
    if (caseData.person.age < 12) {
      score += 30;
      factors.push("child");
    } else if (caseData.person.age > 65) {
      score += 25;
      factors.push("elderly");
    }
  }

  // Time sensitivity
  if (caseData.lastSeen?.timestamp) {
    const hoursMissing =
      (Date.now() - new Date(caseData.lastSeen.timestamp)) / (1000 * 60 * 60);
    if (hoursMissing < 3) {
      score += 20;
      factors.push("recent");
    } else if (hoursMissing > 24) {
      score += 15;
      factors.push("extended");
    }
  }

  // AI urgency indicators
  if (caseData.aiData?.priorityFactors) {
    if (caseData.aiData.priorityFactors.includes("medical")) {
      score += 40;
      factors.push("medical");
    }
  }

  const finalScore = Math.min(score, 100);
  let level = "MEDIUM";
  if (finalScore >= 80) level = "HIGH";
  else if (finalScore < 50) level = "LOW";

  return { level, score: finalScore, factors };
}

// Instance methods
caseSchema.methods.addSighting = async function (sightingData) {
  this.sightings.push(sightingData);
  this.lastSeen = {
    location: sightingData.location,
    timestamp: sightingData.timestamp,
  };
  return this.save();
};

caseSchema.methods.assignVolunteer = async function (userId, zone) {
  this.assignedVolunteers.push({
    user: userId,
    zone: zone,
    status: "assigned",
  });
  return this.save();
};

caseSchema.methods.resolve = async function (outcome, resolvedBy) {
  this.status = "resolved";
  this.resolution = {
    resolvedAt: new Date(),
    resolvedBy,
    outcome,
  };
  return this.save();
};

// Static methods
caseSchema.statics.findNearby = async function (
  coordinates,
  maxDistance = 5000,
) {
  return this.find({
    status: "active",
    "lastSeen.location": {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: coordinates,
        },
        $maxDistance: maxDistance,
      },
    },
  });
};

caseSchema.statics.getActiveHighPriority = async function () {
  return this.find({
    status: "active",
    "priority.level": "HIGH",
  }).sort({ "priority.score": -1, createdAt: -1 });
};

// Indexes for geospatial queries and search performance
caseSchema.index({ "lastSeen.location": "2dsphere" });
caseSchema.index({ "sightings.location": "2dsphere" });
caseSchema.index({ "priority.level": 1 });

const Case = mongoose.model("Case", caseSchema);

export default Case;

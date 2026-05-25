import mongoose from "mongoose";

const schoolNetworkSchema = new mongoose.Schema({
  networkId: {
    type: String,
    unique: true,
    required: true,
    default: () =>
      `school-${Date.now()}-${Math.random().toString(36).substr(2, 6).toUpperCase()}`,
  },
  name: {
    type: String,
    required: true,
    trim: true,
  },
  region: {
    type: String,
    required: true,
    trim: true,
  },
  contact: {
    name: String,
    phone: String,
    email: String,
  },
  organizationType: {
    type: String,
    enum: ["school", "ngo", "humanitarian", "government", "community", "other"],
    default: "school",
  },
  security: {
    kycVerified: { type: Boolean, default: false },
    safeguardingPolicyAccepted: { type: Boolean, default: false },
    dataProtectionOfficer: String,
    emergencyPhone: String,
  },
  operations: {
    incidentResponseLead: String,
    availableResources: [String],
    activeCoverageZones: [String],
    maxConcurrentCases: { type: Number, default: 0 },
  },
  location: {
    type: { type: String, default: "Point" },
    coordinates: [Number], // [longitude, latitude]
    address: String,
  },
  schoolCount: {
    type: Number,
    default: 0,
  },
  volunteerCount: {
    type: Number,
    default: 0,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  notes: String,
  tags: [String],
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Indexes for efficient queries
schoolNetworkSchema.index({ location: "2dsphere" });
schoolNetworkSchema.index({ region: 1, isActive: 1 });

// Update the updatedAt field on save
schoolNetworkSchema.pre("save", function () {
  this.updatedAt = new Date();
});

const SchoolNetwork = mongoose.model("SchoolNetwork", schoolNetworkSchema);

export default SchoolNetwork;

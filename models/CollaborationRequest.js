import mongoose from "mongoose";

const collaborationRequestSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    organizationName: { type: String, required: true, trim: true },
    organizationType: {
      type: String,
      enum: ["school", "ngo", "humanitarian", "government", "company", "community", "other"],
      default: "other",
    },
    contactName: { type: String, required: true, trim: true },
    contactEmail: { type: String, required: true, trim: true, lowercase: true },
    contactPhone: { type: String, trim: true },
    region: { type: String, trim: true },
    proposal: { type: String, required: true, trim: true },
    capabilities: [String],
    preferredChannels: [String],
    status: {
      type: String,
      enum: ["pending", "approved", "rejected", "on_hold"],
      default: "pending",
    },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewNotes: String,
  },
  { timestamps: true },
);

export default mongoose.models.CollaborationRequest ||
  mongoose.model("CollaborationRequest", collaborationRequestSchema);

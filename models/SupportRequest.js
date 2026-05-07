import mongoose from "mongoose";

const supportRequestSchema = new mongoose.Schema(
  {
    requestedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    organizationName: { type: String, required: true, trim: true },
    organizationType: {
      type: String,
      enum: ["school", "ngo", "humanitarian", "government", "community", "other"],
      default: "other",
    },
    requestType: {
      type: String,
      enum: ["volunteers", "transport", "medical", "shelter", "communications", "funding", "other"],
      required: true,
    },
    urgencyLevel: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
    title: { type: String, required: true, trim: true },
    details: { type: String, required: true, trim: true },
    location: { type: String, trim: true },
    neededBefore: Date,
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved", "cancelled"],
      default: "open",
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    resolutionNotes: String,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { timestamps: true },
);

export default mongoose.models.SupportRequest ||
  mongoose.model("SupportRequest", supportRequestSchema);

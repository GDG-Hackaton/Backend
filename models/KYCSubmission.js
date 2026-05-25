import mongoose from "mongoose";

const kycSubmissionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    organizationName: { type: String, trim: true },
    organizationType: {
      type: String,
      enum: ["school", "ngo", "company", "community", "other"],
      default: "other",
    },
    contactEmail: { type: String, trim: true, lowercase: true },
    contactPhone: { type: String, trim: true },
    registrationId: { type: String, trim: true },
    idDocumentUrl: String,
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    reviewNotes: String,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reviewHistory: [
      {
        decision: { type: String, enum: ["approved", "rejected"] },
        notes: String,
        reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        reviewedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

export default mongoose.models.KYCSubmission ||
  mongoose.model("KYCSubmission", kycSubmissionSchema);

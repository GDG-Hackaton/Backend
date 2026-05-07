import mongoose from "mongoose";

const donationSchema = new mongoose.Schema(
  {
    donorType: {
      type: String,
      enum: ["individual", "school", "organization"],
      default: "individual",
    },
    donorName: { type: String, trim: true },
    donorEmail: { type: String, trim: true, lowercase: true },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, default: "ETB" },
    paymentProvider: {
      type: String,
      enum: ["telebirr", "chapa", "manual"],
      default: "chapa",
    },
    paymentReference: { type: String, index: true },
    providerTransactionId: { type: String, index: true },
    status: {
      type: String,
      enum: ["initiated", "paid", "failed", "refunded"],
      default: "initiated",
    },
    caseId: String,
    note: String,
    metadata: mongoose.Schema.Types.Mixed,
    webhookEvents: [
      {
        provider: String,
        receivedAt: { type: Date, default: Date.now },
        payload: mongoose.Schema.Types.Mixed,
      },
    ],
  },
  { timestamps: true },
);

export default mongoose.models.Donation ||
  mongoose.model("Donation", donationSchema);

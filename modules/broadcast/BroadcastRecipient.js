import mongoose from "mongoose";

const broadcastRecipientSchema = new mongoose.Schema({
  platform: {
    type: String,
    enum: ["telegram", "whatsapp", "sms", "facebook"],
    required: true,
  },
  identifier: {
    type: String,
    required: true,
    // For telegram: chat_id, whatsapp: phone number, sms: phone number, facebook: page_id or group_id
  },
  name: {
    type: String,
    default: "",
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  priority: {
    type: String,
    enum: ["HIGH", "MEDIUM", "LOW"],
    default: "MEDIUM",
  },
  language: {
    type: String,
    default: "en",
  },
  tags: [String], // For filtering/categorization
  lastUsed: Date,
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Compound index for efficient queries
broadcastRecipientSchema.index({ platform: 1, isActive: 1 });
broadcastRecipientSchema.index({ platform: 1, priority: 1 });

// Update the updatedAt field on save
broadcastRecipientSchema.pre("save", function (next) {
  this.updatedAt = new Date();
  next();
});

const BroadcastRecipient = mongoose.model(
  "BroadcastRecipient",
  broadcastRecipientSchema,
);

export default BroadcastRecipient;

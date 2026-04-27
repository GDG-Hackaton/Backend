import mongoose from "mongoose";

const auditLogSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  event: { type: String, required: true },
  user: { type: String, default: "system" },
  action: String,
  resource: String,
  ip: String,
  userAgent: String,
  details: mongoose.Schema.Types.Mixed,
  severity: {
    type: String,
    enum: ["info", "warning", "critical", "error"],
    default: "info",
  },
});

const AuditLog = mongoose.model("AuditLog", auditLogSchema);
export default AuditLog;

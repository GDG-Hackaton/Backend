import mongoose from "mongoose";

const monitoringEventSchema = new mongoose.Schema({
  timestamp: { type: Date, default: Date.now },
  type: {
    type: String,
    enum: [
      "response_time",
      "error",
      "database_connection",
      "active_connection",
      "throughput",
      "alert",
    ],
    required: true,
  },
  endpoint: String,
  method: String,
  responseTime: Number,
  statusCode: Number,
  isError: Boolean,
  error: String,
  details: mongoose.Schema.Types.Mixed,
});

const MonitoringEvent = mongoose.model(
  "MonitoringEvent",
  monitoringEventSchema,
);
export default MonitoringEvent;

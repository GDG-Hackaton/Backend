// Database configuration
import mongoose from "mongoose";
import { monitoringService } from "../services/monitoringService.js";
import { logger } from "../utils/logger.js";

const connectDB = async () => {
  try {
    const mongoUri =
      process.env.MONGODB_URI || "mongodb://localhost:27017/reunite";
    await mongoose.connect(mongoUri, {
      maxPoolSize: parseInt("20", 10),
      minPoolSize: parseInt("5", 10),
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    });
    logger.info("database connected");
    await createIndexes();
    monitoringService.recordDatabaseConnections(
      mongoose.connections.filter((conn) => conn.readyState === 1).length,
    );
  } catch (error) {
    logger.error("error on mongoDB connection", { message: error.message });
  }
};

async function createIndexes() {
  try {
    // Wait a bit for models to be registered
    setTimeout(async () => {
      try {
        const Case = mongoose.model("Case");
        await Case.collection.createIndex({ "lastSeen.location": "2dsphere" });
        await Case.collection.createIndex({ caseId: 1 });
        await Case.collection.createIndex({ status: 1, priority: 1 });
        await Case.collection.createIndex({ createdAt: -1 });
        logger.info("Database indexes created");
      } catch (error) {
        logger.warn("Index creation warning", { message: error.message });
      }
    }, 1000);
  } catch (error) {
    logger.warn("Index creation setup warning", { message: error.message });
  }
}

export default connectDB;

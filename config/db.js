import mongoose from "mongoose";
import { monitoringService } from "../services/monitoringService.js";
import { logger } from "../utils/logger.js";

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  try {
    const mongoUri =
      process.env.MONGODB_URI;
    await mongoose.connect(mongoUri, {
      maxPoolSize: parseInt("20", 10),
      minPoolSize: parseInt("5", 10),
      family:4,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    });
    logger.info("database connected");
    await createIndexes();
    monitoringService.recordDatabaseConnections(
      mongoose.connections.filter((conn) => conn.readyState === 1).length,
    );
    return mongoose.connection;
  } catch (error) {
    logger.error("error on mongoDB connection", { message: error.message });
    throw error;
  }
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("database disconnected");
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

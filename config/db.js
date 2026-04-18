import mongoose from "mongoose";
import logger from "../utils/logger.js";
import { MONGODB_URI } from "./env.js";

export const connectDB = async () => {
  try {
    mongoose.set("strictQuery", false);

    const conn = await mongoose.connect(MONGODB_URI, {
      maxPoolSize: 20,
      minPoolSize: 5,
      serverSelectionTimeoutMS: 6000,
      socketTimeoutMS: 50000,
      connectTimeoutMS: 10000,
      autoIndex: false,
    });

    logger.info(`MongoDB connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    logger.error("MongoDB connection error", error);
    throw error;
  }
};

export default connectDB;

import mongoose from 'mongoose';
import { env } from './env.js';
import logger from '../utils/logger.js';

let listenersBound = false;

const bindConnectionEvents = () => {
  if (listenersBound) {
    return;
  }

  mongoose.connection.on('error', (error) => {
    logger.error('MongoDB connection error', { error: error.message, stack: error.stack });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB reconnected');
  });

  listenersBound = true;
};

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  try {
    if (mongoose.connection.readyState === 1) {
      return mongoose.connection;
    }

    const options = {
      autoIndex: env.NODE_ENV !== 'production',
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      family: 4,
    };

    await mongoose.connect(env.MONGODB_URI, options);
    bindConnectionEvents();

    return mongoose.connection;
  } catch (error) {
    logger.error('Failed to connect to MongoDB', { error: error.message, stack: error.stack });
    throw error;
  }
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

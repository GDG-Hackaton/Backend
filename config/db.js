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

    if (!env.MONGODB_URI) {
      throw new Error('MONGODB_URI is not set');
    }

    const options = {
      autoIndex: env.NODE_ENV !== 'production',
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      family: 4,
    };

    const attempts = Math.max(1, env.MONGODB_CONNECT_RETRIES || 1);
    let lastError = null;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await mongoose.connect(env.MONGODB_URI, options);
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        logger.warn('MongoDB connect attempt failed', {
          attempt,
          attempts,
          error: error.message,
        });
        if (attempt < attempts) {
          await new Promise((resolve) =>
            setTimeout(resolve, env.MONGODB_CONNECT_RETRY_DELAY_MS || 1500),
          );
        }
      }
    }

    if (lastError && !env.isProduction && env.MONGODB_URI_FALLBACK) {
      logger.warn('Falling back to local MongoDB URI', {
        fallback: env.MONGODB_URI_FALLBACK,
      });
      await mongoose.connect(env.MONGODB_URI_FALLBACK, options);
      lastError = null;
    }

    if (lastError) {
      throw lastError;
    }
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

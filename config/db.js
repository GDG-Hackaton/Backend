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
<<<<<<< HEAD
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
=======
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
>>>>>>> a1fb9cb0466d0c8d4d6e1a70d95c3b0d1438ee75
    throw error;
  }
};

export const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
<<<<<<< HEAD
  }
};
=======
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
>>>>>>> a1fb9cb0466d0c8d4d6e1a70d95c3b0d1438ee75

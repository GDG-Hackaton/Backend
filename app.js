import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { connectRedis, disconnectRedis, redis } from './config/redis.js';
import authRoutes from './modules/auth/auth.routes.js';
import { wantedRoutes, chatService } from './modules/wanted/index.js';
import { initTelegramBot, handleWebhook, stopTelegramBot } from './telegram/index.js';
import { startDailySummaryCron } from './telegram/wanted/cron/dailySummary.js';
import { cleanupOldUploads } from './modules/wanted/middleware/upload.js';
import emailService from './services/emailService.js';
import logger from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class Application {
  constructor() {
    this.app = express();
    this.server = createServer(this.app);
    this.isReady = false;
    this.isStopping = false;
    this.cronTasks = [];
  }

  async initialize() {
    if (this.isReady) {
      return;
    }

    logger.info('Initializing Falagiye server');

    await this.connectDatabases();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupStaticFiles();
    this.setupErrorHandling();
    await this.initializeServices();

    this.isReady = true;
    logger.info('Server initialization complete');
  }

  async connectDatabases() {
    try {
      await connectDB();
      logger.info('MongoDB connected');

      await connectRedis();
      logger.info('Redis connected');
    } catch (error) {
      logger.error('Database connection failed', {
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }

  setupMiddleware() {
    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://fonts.googleapis.com'],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
            imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
            connectSrc: ["'self'", 'ws:', 'wss:', 'https://api.zegocloud.com'],
            frameSrc: ["'self'", 'https://zegocloud.com'],
          },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: 'cross-origin' },
      }),
    );

    this.app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin || env.CLIENT_URLS.includes(origin)) {
            return callback(null, true);
          }

          logger.warn('Blocked CORS origin', { origin });
          return callback(new Error('Not allowed by CORS'));
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language'],
      }),
    );

    this.app.use(compression());
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));
    this.app.use(cookieParser(env.COOKIE_SECRET));

    this.app.use((req, res, next) => {
      req.preferredLanguage =
        req.preferredLanguage ||
        req.headers['accept-language']?.split(',')[0]?.split('-')[0] ||
        'en';
      next();
    });

    this.app.use(
      morgan(env.isProduction ? 'combined' : 'dev', {
        stream: {
          write: (message) => logger.info(message.trim()),
        },
      }),
    );

    this.app.get('/health', (req, res) => {
      const mongoHealthy = mongoose.connection.readyState === 1;
      const redisHealthy = redis?.status === 'ready';
      const statusCode = mongoHealthy && redisHealthy ? 200 : 503;

      res.status(statusCode).json({
        status: statusCode === 200 ? 'healthy' : 'degraded',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: env.NODE_ENV,
        ready: this.isReady,
        services: {
          mongodb: mongoHealthy ? 'connected' : 'disconnected',
          redis: redisHealthy ? 'connected' : 'disconnected',
        },
      });
    });
  }

  setupRoutes() {
    this.app.use('/api/wanted', wantedRoutes);
    this.app.use('/api/auth', authRoutes);

    if (env.isProduction && env.TELEGRAM_WEBHOOK_URL) {
      this.app.post('/telegram/webhook', express.json(), handleWebhook);
    }

    this.app.use('/api/*', (req, res) => {
      res.status(404).json({
        success: false,
        message: 'API endpoint not found',
      });
    });
  }

  setupStaticFiles() {
    this.app.use(
      '/uploads',
      express.static(path.join(__dirname, '../uploads'), {
        maxAge: '30d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webp') || filePath.endsWith('.jpg') || filePath.endsWith('.png')) {
            res.set('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );

    if (env.isProduction) {
      const clientDistPath = path.join(__dirname, '../../client/dist');

      this.app.use(
        express.static(clientDistPath, {
          maxAge: '7d',
        }),
      );

      this.app.get('*', (req, res) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
          return res.status(404).send('Not found');
        }

        return res.sendFile(path.join(clientDistPath, 'index.html'));
      });
    }
  }

  setupErrorHandling() {
    this.app.use((req, res) => {
      res.status(404).json({
        success: false,
        message: 'Resource not found',
      });
    });

    this.app.use((err, req, res, next) => {
      logger.error('Unhandled request error', {
        error: err.message,
        stack: err.stack,
        path: req.originalUrl,
        method: req.method,
      });

      if (err.name === 'ValidationError') {
        return res.status(400).json({
          success: false,
          message: 'Validation error',
          errors: Object.values(err.errors).map((entry) => ({
            field: entry.path,
            message: entry.message,
          })),
        });
      }

      if (err.code === 11000) {
        return res.status(409).json({
          success: false,
          message: 'Duplicate entry',
          field: err.keyPattern ? Object.keys(err.keyPattern)[0] : undefined,
        });
      }

      if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({
          success: false,
          message: 'Invalid token',
        });
      }

      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          success: false,
          message: 'Token expired',
        });
      }

      const statusCode = err.status || err.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message: env.isProduction ? 'Internal server error' : err.message,
        ...(env.isProduction ? {} : { stack: err.stack }),
      });
    });
  }

  async initializeServices() {
    try {
      chatService.initializeSocket(this.server);
      await emailService.initialize();
      logger.info('Starting Telegram Bot initialization...');
      await initTelegramBot();

      if (env.isProduction) {
        const cron = (await import('node-cron')).default;
        const dailySummaryTask = startDailySummaryCron();
        this.cronTasks.push(dailySummaryTask);

        this.cronTasks.push(
          cron.schedule('0 3 * * 0', async () => {
            logger.info('Running upload cleanup');
            await cleanupOldUploads(30);
          }),
        );

        this.cronTasks.push(
          cron.schedule('0 2 * * *', async () => {
            logger.info('Running expired posts cleanup');
            const { WantedPost } = await import('./modules/wanted/models/WantedPost.js');
            await WantedPost.updateMany(
              { status: 'active', expiresAt: { $lt: new Date() } },
              { status: 'expired' },
            );
          }),
        );

        logger.info('Cron jobs scheduled');
      }
    } catch (error) {
      logger.error('Service initialization failed', {
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }

  async start() {
    if (!this.isReady) {
      await this.initialize();
    }

   logger.info('Attempting to start listener...');
    return new Promise((resolve, reject) => {
      this.server.once('error', (err) => {
    logger.error('Server failed to start', err); // Log the actual error
    reject(err);
  });
      this.server.listen(env.PORT, () => {
        this.server.removeListener('error', reject);
        console.log(">>> DEBUG: Trying to listen on port:", env.PORT);

        logger.info('Falagiye server running', {
          port: env.PORT,
          environment: env.NODE_ENV,
          clientUrls: env.CLIENT_URLS,
          telegramEnabled: env.TELEGRAM_ENABLED,
        });
        resolve(this.server);
      });
    });
  }

  async stop() {
    if (this.isStopping) {
      return;
    }

    this.isStopping = true;
    logger.info('Shutting down gracefully');

    for (const task of this.cronTasks) {
      task?.stop?.();
    }

    await new Promise((resolve, reject) => {
      if (!this.server.listening) {
        resolve();
        return;
      }

      this.server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    await Promise.allSettled([stopTelegramBot(), disconnectDB(), disconnectRedis()]);

    this.isReady = false;
    this.isStopping = false;
    logger.info('Shutdown complete');
  }
}

const app = new Application();

export { app };
export default app;

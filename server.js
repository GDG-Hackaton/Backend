import app from './app.js';
import logger from './utils/logger.js';

let shutdownPromise = null;

const shutdown = async (signal, exitCode = 0) => {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  shutdownPromise = (async () => {
    try {
      logger.info(`${signal} received`);
      await app.stop();
      process.exit(exitCode);
    } catch (error) {
      logger.error('Graceful shutdown failed', {
        error: error.message,
        stack: error.stack,
      });
      process.exit(1);
    }
  })();

  return shutdownPromise;
};

const start = async () => {
  try {
    await app.start();
  } catch (error) {
    logger.error('Server startup failed', { error: error.message, stack: error.stack });
    process.exit(1);
  }
};

start();

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection', {
    reason: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { error: error.message, stack: error.stack });
  void shutdown('uncaughtException', 1);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});


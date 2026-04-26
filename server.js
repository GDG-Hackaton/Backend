import app from "./app.js";
import logger from "./utils/logger.js";

const shutdown = async (signal) => {
  try {
    logger.info(`Received ${signal}, starting graceful shutdown`);
    await app.stop();
    process.exit(0);
  } catch (error) {
    logger.error("Graceful shutdown failed", {
      signal,
      error: error.message,
      stack: error.stack,
    });
    process.exit(1);
  }
};

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

app.start().catch((error) => {
  logger.error("Server startup failed", {
    error: error.message,
    stack: error.stack,
  });
  process.exit(1);
});

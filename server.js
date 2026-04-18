import http from "http";
import app from "./app.js";
import connectDB from "./config/db.js";
import logger from "./utils/logger.js";
import { PORT, NODE_ENV } from "./config/env.js";

const server = http.createServer(app);

const startServer = async () => {
  await connectDB();

  server.listen(PORT, () => {
    logger.info(`Server running in ${NODE_ENV} mode on port ${PORT}`);
  });
};

startServer().catch((error) => {
  logger.error("Server startup failed", error);
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled Rejection", reason);
});

process.on("SIGTERM", () => {
  logger.info("SIGTERM received, closing server");
  server.close(() => {
    logger.info("HTTP server closed");
  });
});

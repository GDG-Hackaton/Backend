import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from "./modules/auth/auth.routes.js";
import { errorResponse, notFoundResponse } from "./utils/helpers.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/health", (req, res) =>
  res.status(200).json({ success: true, status: "ok" }),
);
app.use("/api/v1/auth", authRoutes);

app.use((req, res) => notFoundResponse(res));

app.use((err, req, res, next) => {
  if (err) {
    return errorResponse(
      res,
      err.message || "Internal Server Error",
      err.statusCode || 500,
      err.errors || null,
    );
  }
  return next();
});

export default app;

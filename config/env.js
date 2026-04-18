import "dotenv/config";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PORT = Number(process.env.PORT) || 5000;
export const NODE_ENV = process.env.NODE_ENV || "development";
export const MONGODB_URI =process.env.MONGODB_URI;
export const REDIS_URL = process.env.REDIS_URL || "redis://127.0.0.1:6379";
export const JWT_SECRET = process.env.JWT_SECRET || "please-change-this-secret";
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "30d";
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
export const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";

export default {
  PORT,
  NODE_ENV,
  MONGODB_URI,
  REDIS_URL,
  JWT_SECRET,
  JWT_EXPIRES_IN,
  GEMINI_API_KEY,
  TELEGRAM_BOT_TOKEN,
};

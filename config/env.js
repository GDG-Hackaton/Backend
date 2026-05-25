import 'dotenv/config';
import { logBootstrap } from '../utils/bootstrapLogger.js';

const parseInteger = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isNaN(parsed) ? fallback : parsed;
};

const parseBoolean = (value, fallback = false) => {
  if (value === undefined) {
    return fallback;
  }

  const normalized = String(value).trim().toLowerCase();

  if (['true', '1', 'yes', 'on'].includes(normalized)) {
    return true;
  }

  if (['false', '0', 'no', 'off'].includes(normalized)) {
    return false;
  }

  return fallback;
};

const splitCsv = (value, fallback = []) => {
  if (!value) {
    return fallback;
  }

  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
};

const hasValue = (value) => typeof value === 'string' && value.trim().length > 0;
const isValidAbsoluteUrl = (value) => {
  if (!hasValue(value)) {
    return false;
  }

  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const redisHost = process.env.REDIS_HOST || '127.0.0.1';
const redisPort = parseInteger(process.env.REDIS_PORT, 6379);
const redisPassword = process.env.REDIS_PASSWORD || '';
const redisDb = parseInteger(process.env.REDIS_DB, 0);
const redisAuth = redisPassword ? `:${encodeURIComponent(redisPassword)}@` : '';
const redisUrl = process.env.REDIS_URL || `redis://${redisAuth}${redisHost}:${redisPort}/${redisDb}`;

const clientUrls = splitCsv(
  process.env.CORS_ORIGIN,
  splitCsv(process.env.CLIENT_URL, ['http://localhost:5173']),
);
const smtpUser = process.env.SMTP_USER || '';
const smtpPass = process.env.SMTP_PASS || '';

export const env = {
  NODE_ENV: nodeEnv,
  isProduction,
  PORT: parseInteger(process.env.PORT, 5500),
  CLIENT_URL: process.env.CLIENT_URL || clientUrls[0] || 'http://localhost:5173',
  CLIENT_URLS: clientUrls,
  API_URL: process.env.API_URL || 'http://localhost:5500',
  FRONTEND_URL:
    process.env.FRONTEND_URL ||
    process.env.CLIENT_URL ||
    clientUrls[0] ||
    'http://localhost:5173',

  MONGODB_URI: process.env.MONGODB_URI,
  MONGODB_URI_FALLBACK:
    process.env.MONGODB_URI_FALLBACK || 'mongodb://127.0.0.1:27017/reunite',
  MONGODB_CONNECT_RETRIES: parseInteger(process.env.MONGODB_CONNECT_RETRIES, 3),
  MONGODB_CONNECT_RETRY_DELAY_MS: parseInteger(
    process.env.MONGODB_CONNECT_RETRY_DELAY_MS,
    1500,
  ),

  REDIS_HOST: redisHost,
  REDIS_PORT: redisPort,
  REDIS_PASSWORD: redisPassword,
  REDIS_DB: redisDb,
  REDIS_URL: redisUrl,

  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRE || '7d',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret',
  JWT_REFRESH_EXPIRE: process.env.JWT_REFRESH_EXPIRE || '30d',
  COOKIE_SECRET: process.env.COOKIE_SECRET || 'dev-cookie-secret',

  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: parseInteger(process.env.SMTP_PORT, 587),
  SMTP_SECURE: parseBoolean(process.env.SMTP_SECURE, false),
  SMTP_USER: smtpUser,
  SMTP_PASS: smtpPass,
  EMAIL_FROM: process.env.EMAIL_FROM || 'noreply@reunite.com',
  SUPPORT_EMAIL: process.env.SUPPORT_EMAIL || 'support@reunite.com',
  EMAIL_ENABLED: hasValue(smtpUser) && hasValue(smtpPass),

  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME || 'reunite_bot',
  TELEGRAM_CHANNEL_ID: process.env.TELEGRAM_CHANNEL_ID || '@reunite_world',
  TELEGRAM_CHANNEL_CHAT_ID: process.env.TELEGRAM_CHANNEL_CHAT_ID || '',
  TELEGRAM_WEBHOOK_URL: process.env.TELEGRAM_WEBHOOK_URL || '',
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET || '',
  TELEGRAM_ADMIN_CHAT_IDS: splitCsv(process.env.TELEGRAM_ADMIN_CHAT_IDS),
  TELEGRAM_ENABLED: hasValue(process.env.TELEGRAM_BOT_TOKEN),


  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID || '',
  TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN || '',
  TWILIO_PHONE_NUMBER: process.env.TWILIO_PHONE_NUMBER || '',
  TWILIO_ENABLED:
    hasValue(process.env.TWILIO_ACCOUNT_SID) &&
    hasValue(process.env.TWILIO_AUTH_TOKEN) &&
    hasValue(process.env.TWILIO_PHONE_NUMBER),
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_AUTH_ENABLED: hasValue(process.env.GOOGLE_CLIENT_ID),

  UPLOAD_PATH: process.env.UPLOAD_PATH || './uploads',
  MAX_FILE_SIZE: parseInteger(process.env.MAX_FILE_SIZE, 5 * 1024 * 1024),

  FALAGIYE_WANTED: {
    POST_EXPIRY_DAYS: parseInteger(process.env.WANTED_POST_EXPIRY_DAYS, 90),
    MAX_SECRET_QUESTIONS: 3,
    MIN_SECRET_QUESTIONS: 2,
    MAX_GROUP_CLAIMANTS: 5,
    CLAIM_ATTEMPT_LIMIT: 3,
    TRUST_SCORE_BASE: 50,
    TRUST_SCORE_VERIFIED_PHONE: 10,
    TRUST_SCORE_SUCCESSFUL_RECONNECTION: 20,
    CHAT_EXPIRY_DAYS: 30,
    MAX_PHOTO_SIZE_MB: 5,
    ALLOWED_PHOTO_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
  },

  RATE_LIMIT_WINDOW_MS: parseInteger(process.env.RATE_LIMIT_WINDOW_MS, 60 * 1000),
  RATE_LIMIT_MAX: parseInteger(process.env.RATE_LIMIT_MAX, 100),

  BCRYPT_ROUNDS: parseInteger(process.env.BCRYPT_ROUNDS, 10),
  CORS_ORIGIN: clientUrls,

  LOG_LEVEL: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
  SENTRY_DSN: process.env.SENTRY_DSN || '',

  SCRAPER_ENABLED: parseBoolean(process.env.SCRAPER_ENABLED, isProduction),
  SCRAPER_RUN_ON_STARTUP: parseBoolean(process.env.SCRAPER_RUN_ON_STARTUP, false),

  CHAPA_SECRET_KEY: process.env.CHAPA_SECRET_KEY || "",
  CHAPA_WEBHOOK_SECRET: process.env.CHAPA_WEBHOOK_SECRET || "",
  TELEBIRR_APP_ID: process.env.TELEBIRR_APP_ID || "",
  TELEBIRR_APP_KEY: process.env.TELEBIRR_APP_KEY || "",
  TELEBIRR_WEBHOOK_SECRET: process.env.TELEBIRR_WEBHOOK_SECRET || "",
};

const validationErrors = [];
const validationWarnings = [];

const requiredInProduction = [
  'MONGODB_URI',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'COOKIE_SECRET',
];

for (const key of requiredInProduction) {
  if (isProduction && !hasValue(process.env[key])) {
    validationErrors.push(`Missing required environment variable: ${key}`);
  }
}

if (isProduction && env.JWT_SECRET === 'dev-secret-change-in-production') {
  validationErrors.push('JWT_SECRET must be set to a non-default production value');
}

if (isProduction && env.JWT_REFRESH_SECRET === 'dev-refresh-secret') {
  validationErrors.push('JWT_REFRESH_SECRET must be set to a non-default production value');
}

if (!isValidAbsoluteUrl(env.FRONTEND_URL)) {
  validationErrors.push(`FRONTEND_URL must be a valid absolute http(s) URL. Received: ${env.FRONTEND_URL}`);
}

if (!isValidAbsoluteUrl(env.API_URL)) {
  validationErrors.push(`API_URL must be a valid absolute http(s) URL. Received: ${env.API_URL}`);
}

const invalidClientUrls = env.CLIENT_URLS.filter((entry) => !isValidAbsoluteUrl(entry));

if (invalidClientUrls.length > 0) {
  validationErrors.push(
    `CLIENT_URLS contains invalid URL values: ${invalidClientUrls.join(', ')}`,
  );
}

if (!env.EMAIL_ENABLED) {
  validationWarnings.push('SMTP credentials are not fully configured. Email delivery will be disabled.');
}

if (
  env.TELEGRAM_ENABLED &&
  env.isProduction &&
  !hasValue(env.TELEGRAM_WEBHOOK_SECRET) &&
  hasValue(env.TELEGRAM_WEBHOOK_URL)
) {
  validationWarnings.push('TELEGRAM_WEBHOOK_SECRET is not set. Telegram webhook verification is weaker than recommended.');
}

for (const warning of validationWarnings) {
  logBootstrap('warn', '[env] validation warning', { detail: warning });
}

if (validationErrors.length > 0) {
  for (const error of validationErrors) {
    logBootstrap('error', '[env] validation error', { detail: error });
  }
  process.exit(1);
}

export default env;

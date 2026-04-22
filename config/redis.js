import Redis from 'ioredis';
import { env } from './env.js';
import logger from '../utils/logger.js';

let redisClient = null;
export let redis = null;

export const connectRedis = async () => {
  if (redisClient) {
    return redisClient;
  }

  try {
    redisClient = new Redis(env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
    });
    redis = redisClient;

    redisClient.on('connect', () => logger.info('Redis connected'));
    redisClient.on('ready', () => logger.info('Redis ready'));
    redisClient.on('error', (error) => {
      logger.error('Redis error', { error: error.message, stack: error.stack });
    });
    redisClient.on('close', () => logger.warn('Redis connection closed'));

    await redisClient.connect();
    await redisClient.ping();

    return redisClient;
  } catch (error) {
    logger.error('Failed to connect to Redis', { error: error.message, stack: error.stack });

    if (redisClient) {
      redisClient.disconnect();
    }

    redisClient = null;
    redis = null;
    throw error;
  }
};

export const getRedis = () => {
  if (!redisClient) {
    throw new Error('Redis not initialized');
  }

  return redisClient;
};

export const disconnectRedis = async () => {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    redis = null;
  }
};

export const cacheGet = async (key) => {
  const client = getRedis();
  const data = await client.get(key);

  try {
    return data ? JSON.parse(data) : null;
  } catch {
    return null;
  }
};

export const cacheSet = async (key, value, ttl = 3600) => {
  const client = getRedis();
  await client.set(key, JSON.stringify(value), 'EX', ttl);
};

export const cacheDel = async (pattern) => {
  const client = getRedis();
  let cursor = '0';
  const keys = [];

  do {
    const [nextCursor, batch] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = nextCursor;
    keys.push(...batch);
  } while (cursor !== '0');

  if (keys.length > 0) {
    await client.del(...keys);
  }
};

export const cacheIncr = async (key, ttl = 3600) => {
  const client = getRedis();
  const count = await client.incr(key);

  if (count === 1) {
    await client.expire(key, ttl);
  }

  return count;
};

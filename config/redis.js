import Redis from 'ioredis';
import { env } from './env.js';
import logger from '../utils/logger.js';

let redisClient = null;
export let redis = null;
const memoryStore = new Map();
const memoryExpiryTimers = new Map();

const clearMemoryKeyTimer = (key) => {
  const timer = memoryExpiryTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    memoryExpiryTimers.delete(key);
  }
};

const scheduleMemoryKeyExpiry = (key, ttlSeconds) => {
  clearMemoryKeyTimer(key);
  const timeoutMs = Math.max(1, ttlSeconds * 1000);
  const timer = setTimeout(() => {
    memoryStore.delete(key);
    memoryExpiryTimers.delete(key);
  }, timeoutMs);
  memoryExpiryTimers.set(key, timer);
};

const createRedisFallback = () => ({
  status: 'ready',
  async ping() {
    return 'PONG';
  },
  async get(key) {
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  },
  async set(key, value, mode, ttl) {
    memoryStore.set(key, String(value));
    if (mode === 'EX' && Number.isFinite(Number(ttl))) {
      scheduleMemoryKeyExpiry(key, Number(ttl));
    }
    return 'OK';
  },
  async setex(key, ttlSeconds, value) {
    memoryStore.set(key, String(value));
    scheduleMemoryKeyExpiry(key, Number(ttlSeconds));
    return 'OK';
  },
  async del(...keys) {
    let deleted = 0;
    keys.forEach((key) => {
      if (memoryStore.delete(key)) {
        deleted += 1;
      }
      clearMemoryKeyTimer(key);
    });
    return deleted;
  },
  async ttl(key) {
    return memoryStore.has(key) ? 60 : -1;
  },
  async expire(key, ttlSeconds) {
    if (!memoryStore.has(key)) {
      return 0;
    }
    scheduleMemoryKeyExpiry(key, Number(ttlSeconds));
    return 1;
  },
  async incr(key) {
    const current = Number.parseInt(memoryStore.get(key) || '0', 10);
    const next = current + 1;
    memoryStore.set(key, String(next));
    return next;
  },
  async keys(pattern = '*') {
    if (pattern === '*') {
      return Array.from(memoryStore.keys());
    }
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp(`^${escaped}$`);
    return Array.from(memoryStore.keys()).filter((key) => regex.test(key));
  },
  async scan(cursor = '0', _matchKeyword, pattern = '*') {
    const keys = await this.keys(pattern);
    return ['0', keys];
  },
  multi() {
    const operations = [];
    const context = {
      incr(key) {
        operations.push(async () => thisClient.incr(key));
        return context;
      },
      expire(key, ttlSeconds) {
        operations.push(async () => thisClient.expire(key, ttlSeconds));
        return context;
      },
      async exec() {
        const results = [];
        for (const operation of operations) {
          const value = await operation();
          results.push([null, value]);
        }
        return results;
      },
    };
    const thisClient = this;
    return context;
  },
  disconnect() {},
  async quit() {},
});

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
    logger.warn('Falling back to in-memory cache because Redis is unavailable');
    redisClient = createRedisFallback();
    redis = redisClient;
    return redisClient;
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
    if (typeof redisClient.quit === 'function') {
      await redisClient.quit();
    }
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

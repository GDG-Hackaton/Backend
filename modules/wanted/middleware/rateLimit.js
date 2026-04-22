// server/modules/wanted/middleware/rateLimit.js
import { redis } from '../../../config/redis.js';

export const rateLimit = (options = {}) => {
  const {
    windowMs = 60 * 1000, 
    max = 1000,
    keyGenerator = (req) => req.user?.id || req.ip,
    skip = () => false,
    message = 'Too many requests, please try again later.',
  } = options;

  return async (req, res, next) => {
    try {
      if (skip(req)) {
        return next();
      }
      const isDev = process.env.NODE_ENV === 'development';
      const effectiveMax = isDev ? max * 2 : max;
      const effectiveWindow = isDev ? windowMs / 2 : windowMs;

      const key = `wanted:ratelimit:${keyGenerator(req)}`;
      const lang = req.preferredLanguage || 'en';

      const current = await redis.get(key);

      if (current && parseInt(current) >= effectiveMax) {
        const ttl = await redis.ttl(key);

        res.set({
          'X-RateLimit-Limit': effectiveMax,
          'X-RateLimit-Remaining': 0,
          'X-RateLimit-Reset': Math.floor(Date.now() / 1000) + ttl,
          'Retry-After': ttl,
        });

        return res.status(429).json({
          success: false,
          message: lang === 'am'
            ? 'በጣም ብዙ ጥያቄዎች። እባክዎ ቆይተው ይሞክሩ።'
            : message,
          retryAfter: ttl,
        });
      }

      const multi = redis.multi();
      multi.incr(key);
      multi.expire(key, Math.ceil(effectiveWindow / 1000));

      const [newCount] = await multi.exec();

      res.set({
        'X-RateLimit-Limit': effectiveMax,
        'X-RateLimit-Remaining': Math.max(0, effectiveMax - newCount),
        'X-RateLimit-Reset': Math.floor(Date.now() / 1000) + Math.ceil(effectiveWindow / 1000),
      });

      next();
    } catch (error) {
      console.error('Rate limit middleware error:', error);
      next();
    }
  };
};

export const rateLimiters = {
  claim: rateLimit({
    windowMs: 60 * 60 * 1000, 
    max: 1000,
    keyGenerator: (req) => `${req.user?.id}:claim`,
    message: 'Too many claim attempts. Please try again later.',
  }),

  createPost: rateLimit({
    windowMs: 60 * 60 * 1000, 
    max: process.env.NODE_ENV === 'development' ? 2000 : 500, 
    keyGenerator: (req) => `${req.user?.id}:create_post`,
    message: 'You can only create 5 posts per day.',
  }),

  api: rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: process.env.NODE_ENV === 'development' ? 2000 : 1000,
  }),

  browse: rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: process.env.NODE_ENV === 'development' ? 3000 : 2000,
  }),

  message: rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 600,
    keyGenerator: (req) => `${req.user?.id}:messages`,
    message: 'Message rate limit exceeded.',
  }),

  verification: rateLimit({
    windowMs: 60 * 60 * 1000, 
    max: 5,
    keyGenerator: (req) => `${req.user?.id}:verification`,
    message: 'Too many verification attempts.',
  }),
};

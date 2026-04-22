// Create and run this script
// server/scripts/clearMyRateLimit.js
import Redis from 'ioredis';
import { config } from 'dotenv';
config();

const clearMyLimit = async () => {
  const redis = new Redis(process.env.REDIS_URL);

  try {
    // Find your specific rate limit keys
    const keys = await redis.keys('wanted:ratelimit:*:create_post');
    console.log('Found keys:', keys);
    
    // Delete them all
    if (keys.length > 0) {
      await redis.del(keys);
      console.log('✅ Deleted all create_post rate limit keys');
    }
    
    // Also delete browse keys
    const browseKeys = await redis.keys('wanted:ratelimit:*:browse');
    if (browseKeys.length > 0) {
      await redis.del(browseKeys);
      console.log('✅ Deleted browse rate limit keys');
    }
    
    await redis.quit();
    process.exit(0);
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
};

clearMyLimit();

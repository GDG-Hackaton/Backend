// server/scripts/cleanCloudRedis.js
import Redis from 'ioredis';
import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';

const cleanCloudRedis = async () => {
  console.log('🔌 Connecting to cloud Redis...');
  console.log('Host:', process.env.REDIS_URL);
  
  const redis = new Redis(process.env.REDIS_URL);

  try {
    await redis.ping();
    console.log('✅ Connected to cloud Redis');

    // Find all rate limit keys
    const keys = await redis.keys('wanted:ratelimit:*');
    console.log(`📊 Found ${keys.length} rate limit keys`);
    
    if (keys.length > 0) {
      // Show sample keys
      console.log('Sample keys:', keys.slice(0, 5));
      
      // Delete all rate limit keys
      const deleted = await redis.del(keys);
      console.log(`✅ Deleted ${deleted} rate limit keys`);
    }

    // Also check for other wanted keys
    const allWantedKeys = await redis.keys('wanted:*');
    console.log(`📊 Total wanted keys: ${allWantedKeys.length}`);
    
    if (allWantedKeys.length > 0) {
      console.log('Sample:', allWantedKeys.slice(0, 5));
    }

    // Optional: Clear everything (careful!)
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    rl.question('❓ Clear ALL Redis data? (yes/no): ', async (answer) => {
      if (answer.toLowerCase() === 'yes') {
        await redis.flushall();
        console.log('✅ All Redis data cleared');
      }
      rl.close();
      await redis.quit();
      process.exit(0);
    });

  } catch (error) {
    console.error('❌ Error:', error);
    await redis.quit();
    process.exit(1);
  }
};

cleanCloudRedis();

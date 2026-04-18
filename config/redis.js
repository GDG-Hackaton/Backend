import Redis from "ioredis";
import logger from "../utils/logger.js";
import { REDIS_URL } from "./env.js";

const redis = new Redis(REDIS_URL);

redis.on("connect", () => logger.info("Redis connected"));
redis.on("error", (error) => logger.error("Redis connection error", error));

export default redis;

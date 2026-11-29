import { createIORedisClient, RedisConnection } from 'bullmq';
import { Redis } from 'ioredis';

// BullMQ loads its Redis client with require(), which this ES-module build
// does not have. This is the same client, constructed the same way, handed
// to it through the hook it offers for that.
RedisConnection.clientFactory = (options) =>
  createIORedisClient(new Redis(options));

/**
 * Hands BullMQ its Redis client. BullMQ loads the client with `require()`,
 * which this ES-module build does not have, so the client is constructed
 * here and passed through the hook BullMQ offers for that (see D73).
 * Imported for its side effect by the modules that open a queue or a worker.
 */
import { createIORedisClient, RedisConnection } from 'bullmq';
import { Redis } from 'ioredis';

// The same client BullMQ would load itself, constructed the same way.
RedisConnection.clientFactory = (options) =>
  createIORedisClient(new Redis(options));

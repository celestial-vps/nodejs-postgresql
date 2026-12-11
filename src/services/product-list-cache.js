import { createHash } from 'node:crypto';
import { redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

const versionKey = 'cache:products:public-list:version';
const cacheTtlSeconds = 30;
const cacheCommandTimeoutMs = 100;

async function boundedCacheCommand(command) {
  let timer;
  try {
    return await Promise.race([
      command,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(undefined), cacheCommandTimeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function cacheKey(query, version) {
  const normalizedQuery = Object.fromEntries(
    Object.entries(query).sort(([left], [right]) => left.localeCompare(right))
  );
  const digest = createHash('sha256').update(JSON.stringify(normalizedQuery)).digest('hex');
  return `cache:products:public-list:v${version}:${digest}`;
}

export async function getOrLoadPublicProductList(query, loader) {
  if (redis.status !== 'ready') return loader();
  let key;
  try {
    const version = await boundedCacheCommand(redis.get(versionKey));
    if (version === undefined) return loader();
    key = cacheKey(query, version ?? '0');
    const cached = await boundedCacheCommand(redis.get(key));
    if (cached === undefined) return loader();
    if (cached) return JSON.parse(cached);
  } catch (error) {
    logger.warn({ err: error }, 'public product cache read failed');
  }

  const value = await loader();
  if (!key) return value;
  if (redis.status !== 'ready') return value;

  try {
    await boundedCacheCommand(redis.set(key, JSON.stringify(value), 'EX', cacheTtlSeconds));
  } catch (error) {
    logger.warn({ err: error }, 'public product cache write failed');
  }
  return value;
}

export async function invalidatePublicProductListCache() {
  if (redis.status !== 'ready') return;
  try {
    await boundedCacheCommand(redis.incr(versionKey));
  } catch (error) {
    // Old values expire after 30 seconds; Redis failure must not undo a saved product.
    logger.warn({ err: error }, 'public product cache invalidation failed');
  }
}

import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import Redis from 'ioredis';
import { AuthenticatedRequest } from './auth';

export interface SlidingRateLimitOptions {
  keyPrefix: string;
  windowSeconds: number;
  maxRequests: number;
  keyExtractor: (req: Request) => string;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local nowMs = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, nowMs - windowMs)
local current = redis.call('ZCARD', key)
if current >= limit then
  return {0, current}
end
redis.call('ZADD', key, nowMs, member)
redis.call('PEXPIRE', key, windowMs)
return {1, current + 1}
`;

export function createSlidingRateLimiter(redis: Redis, opts: SlidingRateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = opts.keyExtractor(req);
      const key = `rl:${opts.keyPrefix}:${id}`;
      const nowMs = Date.now();
      const windowMs = opts.windowSeconds * 1000;
      const member = `${nowMs}:${crypto.randomUUID()}`;
      const [allowed] = (await redis.eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(nowMs),
        String(windowMs),
        String(opts.maxRequests),
        member
      )) as [number, number];

      if (allowed !== 1) {
        res.status(429).json({
          error: 'Too many requests. Please slow down and try again shortly.',
          code: 'RATE_LIMITED',
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function extractBidRateKey(req: Request): string {
  const authReq = req as AuthenticatedRequest;
  const userId = authReq.auth?.userId ?? req.ip ?? 'anon';
  const auctionId = typeof req.body?.auctionId === 'string' ? req.body.auctionId : 'any';
  return `${userId}:${auctionId}`;
}

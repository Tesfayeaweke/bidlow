import http from 'http';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { AppEnv } from './config/env';
import { createDbPool } from './db/pool';
import { createRedisClient } from './redis/client';
import { BiddingLuaScripts } from './redis/scripts';
import { createAuthMiddleware } from './middleware/auth';
import { createSlidingRateLimiter, extractBidRateKey } from './middleware/rateLimit';
import { AuthService, SandboxSmsTransport, SmsTransport } from './modules/auth/AuthService';
import { createAuthRouter } from './modules/auth/auth.routes';
import { WalletService } from './modules/wallet/WalletService';
import { createWalletRouter } from './modules/wallet/wallet.routes';
import {
  InMemorySandboxVerificationRegistry,
  createPaymentAdapters,
} from './modules/payments/adapters';
import { PaymentService } from './modules/payments/PaymentService';
import { createPaymentsRouter } from './modules/payments/payments.routes';
import { BidWriterWorker } from './modules/bidding/BidWriterWorker';
import { BiddingService } from './modules/bidding/BiddingService';
import { createBiddingRouter } from './modules/bidding/bidding.routes';
import { AuctionService } from './modules/auctions/AuctionService';
import { AuctionCloseService } from './modules/auctions/AuctionCloseService';
import { createAuctionsRouter } from './modules/auctions/auctions.routes';
import { RealtimeHub } from './ws/hub';

export interface HowlowAppContext {
  app: express.Express;
  server: http.Server;
  pool: Pool;
  redis: Redis;
  scripts: BiddingLuaScripts;
  hub: RealtimeHub;
  smsTransport: SandboxSmsTransport;
  sandboxPaymentRegistry: InMemorySandboxVerificationRegistry;
  authService: AuthService;
  walletService: WalletService;
  paymentService: PaymentService;
  biddingService: BiddingService;
  bidWriter: BidWriterWorker;
  auctionService: AuctionService;
  closeService: AuctionCloseService;
  shutdown: () => Promise<void>;
}

export async function createHowlowApp(
  env: AppEnv,
  customSmsTransport?: SmsTransport
): Promise<HowlowAppContext> {
  const pool = createDbPool(env.DATABASE_URL);
  const redis = createRedisClient(env.REDIS_URL);
  const scripts = new BiddingLuaScripts(redis);
  await scripts.loadAll();

  const app = express();
  const server = http.createServer(app);
  const hub = new RealtimeHub(server, env);

  // Capture raw request bytes specifically for cryptographic webhook verification
  app.use('/api/v1/webhooks', express.raw({ type: 'application/json', limit: '1mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Read-only static serving of Stage 1 studio prize photos if requested by URL
  const prototypeImagesDir = path.resolve(__dirname, '../../prototype/public/images');
  app.use('/images', express.static(prototypeImagesDir));

  const authMw = createAuthMiddleware(env);
  const otpLimiter = createSlidingRateLimiter(redis, {
    keyPrefix: 'otp',
    windowSeconds: 600,
    maxRequests: env.NODE_ENV === 'test' ? 50 : 5,
    keyExtractor: (req) => `${req.ip}:${String(req.body?.phone ?? '')}`,
  });
  const loginLimiter = createSlidingRateLimiter(redis, {
    keyPrefix: 'login',
    windowSeconds: 300,
    maxRequests: env.NODE_ENV === 'test' ? 100 : 20,
    keyExtractor: (req) => `${req.ip}:${String(req.body?.phone ?? '')}`,
  });
  const bidLimiter = createSlidingRateLimiter(redis, {
    keyPrefix: 'bid',
    windowSeconds: 1,
    maxRequests: env.NODE_ENV === 'test' ? 200 : 2,
    keyExtractor: extractBidRateKey,
  });

  const sandboxSms = new SandboxSmsTransport();
  const smsTransport = customSmsTransport ?? sandboxSms;
  const sandboxRegistry = new InMemorySandboxVerificationRegistry();

  const authService = new AuthService(pool, redis, env, smsTransport);
  const walletService = new WalletService(pool);
  const adapters = createPaymentAdapters(env, sandboxRegistry);
  const paymentService = new PaymentService(pool, walletService, adapters, env, sandboxRegistry);
  const bidWriter = new BidWriterWorker(pool, redis);
  const biddingService = new BiddingService(
    pool,
    redis,
    scripts,
    walletService,
    bidWriter,
    hub
  );
  const auctionService = new AuctionService(pool, redis);
  const closeService = new AuctionCloseService(
    pool,
    redis,
    scripts,
    bidWriter,
    walletService,
    hub
  );

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      await redis.ping();
      res.status(200).json({ status: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded' });
    }
  });

  app.use(
    '/api/v1/auth',
    createAuthRouter(authService, authMw.requireAuth, otpLimiter, loginLimiter, authMw.verifyEthiopiaGeo)
  );
  app.use('/api/v1/wallet', createWalletRouter(walletService, authMw.requireAuth));
  app.use(
    '/api/v1',
    createPaymentsRouter(paymentService, authMw.requireAuth, (userId, balance) => {
      hub.notifyUser(userId, { type: 'WALLET_UPDATED', balance });
    })
  );
  app.use(
    '/api/v1/auctions',
    createAuctionsRouter(
      auctionService,
      closeService,
      env,
      authMw.requireAuth,
      authMw.requireAdminRole
    )
  );
  app.use(
    '/api/v1/bids',
    createBiddingRouter(
      biddingService,
      authMw.requireAuth,
      authMw.requirePlayerRole,
      authMw.verifyPlayIntegrity,
      bidLimiter
    )
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return {
    app,
    server,
    pool,
    redis,
    scripts,
    hub,
    smsTransport: sandboxSms,
    sandboxPaymentRegistry: sandboxRegistry,
    authService,
    walletService,
    paymentService,
    biddingService,
    bidWriter,
    auctionService,
    closeService,
    shutdown: async () => {
      closeService.stopScheduler();
      await bidWriter.stop();
      hub.close();
      await redis.quit();
      await pool.end();
    },
  };
}

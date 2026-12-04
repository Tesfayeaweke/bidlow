import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppEnv } from '../../config/env';
import { AuthenticatedRequest } from '../../middleware/auth';
import { AuctionService, AuctionError } from './AuctionService';
import { AuctionCloseService } from './AuctionCloseService';

const CreateAuctionSchema = z.object({
  title: z.string().min(2).max(160),
  description: z.string().min(2),
  category: z.string().min(2).max(32).default('General'),
  prizeImageUrl: z.string().min(1),
  prizeValue: z.union([z.string(), z.number()]),
  bidFee: z.union([z.string(), z.number()]),
  minBid: z.union([z.string(), z.number()]),
  maxBid: z.union([z.string(), z.number()]),
  durationMinutes: z.coerce.number().int().positive().max(10080),
});

export function createAuctionsRouter(
  auctionService: AuctionService,
  closeService: AuctionCloseService,
  env: AppEnv,
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void,
  requireAdminRole: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void
): Router {
  const router = Router();

  router.get('/', async (_req, res, next) => {
    try {
      const auctions = await auctionService.listAuctions();
      res.status(200).json({ auctions });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const auction = await auctionService.getAuction(id);
      res.status(200).json(auction);
    } catch (err) {
      handleAuctionError(err, res, next);
    }
  });

  router.get('/:id/audit', async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const audit = await closeService.getPublicAudit(id);
      res.status(200).json(audit);
    } catch (err) {
      handleAuctionError(err, res, next);
    }
  });

  router.post('/', requireAuth, requireAdminRole, async (req, res, next) => {
    try {
      const body = CreateAuctionSchema.parse(req.body);
      const created = await auctionService.createAuction(body);
      res.status(201).json(created);
    } catch (err) {
      handleAuctionError(err, res, next);
    }
  });

  router.post('/:id/close', requireAuth, requireAdminRole, async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const result = await closeService.closeAuction(id);
      res.status(200).json(result);
    } catch (err) {
      handleAuctionError(err, res, next);
    }
  });

  router.post('/:id/cancel', requireAuth, requireAdminRole, async (req, res, next) => {
    try {
      const id = z.string().uuid().parse(req.params.id);
      const outcome = await closeService.cancelAndRefundAuction(id);
      res.status(200).json(outcome);
    } catch (err) {
      handleAuctionError(err, res, next);
    }
  });

  // Strictly gated non-production demo reveal endpoint (disabled by default)
  if (env.NODE_ENV !== 'production' && env.ALLOW_SANDBOX_DEMO_CONTROLS) {
    router.post('/:id/demo-reveal', requireAuth, async (req, res, next) => {
      try {
        const id = z.string().uuid().parse(req.params.id);
        const result = await closeService.closeAuction(id);
        res.status(200).json(result);
      } catch (err) {
        handleAuctionError(err, res, next);
      }
    });
  }

  return router;
}

function handleAuctionError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof AuctionError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
    return;
  }
  next(err);
}

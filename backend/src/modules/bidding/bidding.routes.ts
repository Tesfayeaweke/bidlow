import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../middleware/auth';
import { BiddingService, BiddingError } from './BiddingService';

const PlaceBidSchema = z.object({
  auctionId: z.string().uuid(),
  amount: z.union([z.string().min(1), z.number()]),
});

export function createBiddingRouter(
  biddingService: BiddingService,
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void,
  requirePlayerRole: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void,
  verifyPlayIntegrity: (req: Request, res: Response, next: NextFunction) => void,
  bidRateLimiter: (req: Request, res: Response, next: NextFunction) => Promise<void>
): Router {
  const router = Router();

  router.post(
    '/',
    requireAuth,
    requirePlayerRole,
    verifyPlayIntegrity,
    bidRateLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = PlaceBidSchema.parse(req.body);
        const idemHeader = req.header('idempotency-key');
        const result = await biddingService.placeBid({
          userId: req.auth!.userId,
          auctionId: body.auctionId,
          amount: body.amount,
          requestIdempotencyKey: idemHeader,
        });
        res.status(201).json(result);
      } catch (err) {
        if (err instanceof BiddingError) {
          res.status(err.statusCode).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof z.ZodError) {
          res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
          return;
        }
        next(err);
      }
    }
  );

  router.get('/mine/:auctionId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const auctionId = z.string().uuid().parse(req.params.auctionId);
      const bids = await biddingService.getMyBids(req.auth!.userId, auctionId);
      res.status(200).json({ bids });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: 'Invalid auctionId UUID' });
        return;
      }
      next(err);
    }
  });

  return router;
}

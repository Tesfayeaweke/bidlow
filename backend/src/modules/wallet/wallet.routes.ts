import { Router, Response, NextFunction } from 'express';
import { WalletService, WalletError } from './WalletService';
import { AuthenticatedRequest } from '../../middleware/auth';

export function createWalletRouter(
  walletService: WalletService,
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void
): Router {
  const router = Router();

  router.get('/balance', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const balance = await walletService.getBalance(req.auth!.userId);
      res.status(200).json({ balance, currency: 'ETB' });
    } catch (err) {
      if (err instanceof WalletError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.get('/transactions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const allowed = new Set(['all', 'UNIQUE', 'TAKEN', 'TOPUP', 'REFUND']);
      const filter = allowed.has(rawFilter)
        ? (rawFilter as 'all' | 'UNIQUE' | 'TAKEN' | 'TOPUP' | 'REFUND')
        : 'all';

      const items = await walletService.listTransactions(req.auth!.userId, { search, filter });
      res.status(200).json({ transactions: items });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

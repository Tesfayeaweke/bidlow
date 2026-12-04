import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../../middleware/auth';
import { PaymentService, PaymentError } from './PaymentService';
import { PaymentMethod } from './PaymentGatewayAdapter';

const TopupInitiateSchema = z.object({
  amount: z.union([z.string(), z.number()]),
  paymentMethod: z.enum(['chapa', 'telebirr', 'cbebirr', 'mpesa', 'arifpay', 'santimpay']),
});

export function createPaymentsRouter(
  paymentService: PaymentService,
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void,
  onWalletUpdated?: (userId: string, balanceAfter: string) => void
): Router {
  const router = Router();

  router.post('/wallet/topup/initiate', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = TopupInitiateSchema.parse(req.body);
      const session = await paymentService.initiateTopup({
        userId: req.auth!.userId,
        amount: body.amount,
        paymentMethod: body.paymentMethod as PaymentMethod,
      });
      res.status(201).json(session);
    } catch (err) {
      handlePaymentError(err, res, next);
    }
  });

  // Note: mounted with express.raw({ type: 'application/json' }) in app.ts so req.body is raw Buffer
  router.post('/webhooks/:provider', async (req: Request, res, next) => {
    try {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}), 'utf8');

      const provider = Array.isArray(req.params.provider)
        ? req.params.provider[0]
        : req.params.provider;
      const result = await paymentService.handleWebhook(provider, rawBody, req.headers);
      if (result.credited && result.userId && result.balanceAfter && onWalletUpdated) {
        onWalletUpdated(result.userId, result.balanceAfter);
      }
      res.status(200).json(result);
    } catch (err) {
      handlePaymentError(err, res, next);
    }
  });

  return router;
}

function handlePaymentError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof PaymentError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues.map((i) => i.message).join('; ') });
    return;
  }
  next(err);
}

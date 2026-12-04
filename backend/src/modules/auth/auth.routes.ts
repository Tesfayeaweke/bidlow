import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthService, AuthError } from './AuthService';
import { AuthenticatedRequest } from '../../middleware/auth';

const OtpSchema = z.object({
  phone: z.string().min(9),
  purpose: z.enum(['register', 'reset']).default('register'),
});

const RegisterSchema = z.object({
  phone: z.string().min(9),
  fullName: z.string().min(2).max(120),
  pin: z.string().regex(/^\d{4,6}$/),
  otpCode: z.string().regex(/^\d{6}$/),
  ageConfirmed18Plus: z.boolean(),
  countryCode: z.string().length(2).optional(),
});

const LoginSchema = z.object({
  phone: z.string().min(9),
  pin: z.string().min(4).max(6),
});

export function createAuthRouter(
  authService: AuthService,
  requireAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => void,
  otpLimiter: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  loginLimiter: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  verifyGeo: (req: Request, res: Response, next: NextFunction) => void
): Router {
  const router = Router();

  router.post('/otp/request', verifyGeo, otpLimiter, async (req, res, next) => {
    try {
      const body = OtpSchema.parse(req.body);
      const result = await authService.requestOtp(body.phone, body.purpose);
      res.status(200).json(result);
    } catch (err) {
      handleAuthRouteError(err, res, next);
    }
  });

  router.post('/register', verifyGeo, async (req, res, next) => {
    try {
      const body = RegisterSchema.parse(req.body);
      const result = await authService.register(body);
      res.status(201).json(result);
    } catch (err) {
      handleAuthRouteError(err, res, next);
    }
  });

  router.post('/login', verifyGeo, loginLimiter, async (req, res, next) => {
    try {
      const body = LoginSchema.parse(req.body);
      const result = await authService.login(body.phone, body.pin);
      res.status(200).json(result);
    } catch (err) {
      handleAuthRouteError(err, res, next);
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const profile = await authService.getProfile(req.auth!.userId);
      res.status(200).json(profile);
    } catch (err) {
      handleAuthRouteError(err, res, next);
    }
  });

  return router;
}

function handleAuthRouteError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof AuthError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    return;
  }
  next(err);
}

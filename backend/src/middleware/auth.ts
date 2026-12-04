import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppEnv } from '../config/env';

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    role: 'user' | 'operator' | 'admin';
  };
}

interface JwtPayload {
  sub: string;
  role: 'user' | 'operator' | 'admin';
}

export function createAuthMiddleware(env: AppEnv) {
  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({ error: 'Missing bearer token' });
      return;
    }

    try {
      const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
      if (!decoded || !decoded.sub || !decoded.role) {
        res.status(401).json({ error: 'Invalid token claims' });
        return;
      }
      req.auth = { userId: decoded.sub, role: decoded.role };
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  }

  function requirePlayerRole(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    // Zero insider bidding: admin and operator accounts are strictly barred from placing bids
    if (req.auth.role !== 'user') {
      res.status(403).json({
        error: 'Staff and admin accounts are prohibited from placing bids',
        code: 'INSIDER_BID_FORBIDDEN',
      });
      return;
    }
    next();
  }

  function requireAdminRole(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.auth.role !== 'admin' && req.auth.role !== 'operator') {
      res.status(403).json({ error: 'Admin or operator role required' });
      return;
    }
    next();
  }

  function verifyPlayIntegrity(req: Request, res: Response, next: NextFunction): void {
    if (env.PLAY_INTEGRITY_MODE !== 'enforce') {
      next();
      return;
    }
    const token = req.header('x-play-integrity-token');
    if (!token || token.trim().length < 16) {
      res.status(403).json({
        error: 'Valid Google Play Integrity attestation token is required',
        code: 'PLAY_INTEGRITY_REQUIRED',
      });
      return;
    }
    next();
  }

  function verifyEthiopiaGeo(req: Request, res: Response, next: NextFunction): void {
    if (env.GEO_FENCE_MODE !== 'enforce') {
      next();
      return;
    }
    const allowed = new Set(
      env.ALLOWED_COUNTRIES.split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
    );
    const country = (
      req.header('cf-ipcountry') ||
      req.header('x-country-code') ||
      ''
    )
      .trim()
      .toUpperCase();

    if (!country || !allowed.has(country)) {
      res.status(403).json({
        error: 'HOWLOW is currently available only within authorized regions (Ethiopia)',
        code: 'GEO_RESTRICTED',
      });
      return;
    }
    next();
  }

  return {
    requireAuth,
    requirePlayerRole,
    requireAdminRole,
    verifyPlayIntegrity,
    verifyEthiopiaGeo,
  };
}

import type { RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';

/**
 * General API rate limit (in addition to the stricter login and password limits). Runs after the session
 * loader: signed-in callers are counted per session, anonymous ones per IP. In-memory store: correct for
 * one API instance; use a shared store when scaling out (Phase 8).
 */
export function apiRateLimit(perMinute: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => (req.auth ? `s:${req.auth.tokenHash}` : `ip:${ipKeyGenerator(req.ip ?? '')}`),
    // Liveness probes must keep working under load.
    skip: (req) => req.path === '/health',
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again in a minute.')),
  });
}

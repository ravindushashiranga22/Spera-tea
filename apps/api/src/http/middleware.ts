import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';
import { loadAuthContext } from '../services/authContext.js';
import { resolveSession, revokeSession } from '../services/sessions.js';
import type { AppDeps } from './context.js';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  req.requestId = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
};

export function requestLogger(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const meta = {
        requestId: req.requestId,
        method: req.method,
        path: req.path, // no query string: it can carry search terms
        status: res.statusCode,
        durationMs: Math.round(ms),
        userId: req.auth ? String(req.auth.user._id) : undefined,
      };
      if (res.statusCode >= 500) logger.error('request', meta);
      else if (res.statusCode >= 400) logger.warn('request', meta);
      else logger.info('request', meta);
    });
    next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence in depth (ADR-003): together with the SameSite=Lax cookie, every state-changing request
 * must come from the web app's exact origin. Requests without an Origin header are refused as well.
 */
export function originCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    if (req.get('origin') !== appOrigin) {
      return next(new AppError(403, 'FORBIDDEN', 'Cross-origin request blocked.'));
    }
    next();
  };
}

/** Attaches `req.auth` when a valid session cookie is present. Never rejects by itself. */
export function sessionLoader(deps: AppDeps): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[deps.cookieName];
    const session = await resolveSession(typeof token === 'string' ? token : undefined, deps.sessions);
    if (!session) return next();
    const auth = await loadAuthContext(session.userId, session.tokenHash);
    if (!auth) {
      // User deactivated or deleted: kill the session immediately.
      await revokeSession(session.tokenHash);
      res.clearCookie(deps.cookieName, { path: '/' });
      return next();
    }
    req.auth = auth;
    next();
  };
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'Not found.'));
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    let status = 500;
    let body: { code: string; message: string; details?: { path: string; message: string }[] };

    if (err instanceof AppError) {
      status = err.status;
      body = { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) };
    } else if (err instanceof ZodError) {
      status = 400;
      body = {
        code: 'VALIDATION_ERROR',
        message: 'Some fields are invalid.',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      };
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      body = { code: 'VALIDATION_ERROR', message: 'Malformed JSON body.' };
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      body = { code: 'VALIDATION_ERROR', message: 'Request body is too large.' };
    } else if (err?.type === 'encoding.unsupported' || err?.type === 'charset.unsupported') {
      status = 415;
      body = { code: 'VALIDATION_ERROR', message: 'Unsupported request encoding.' };
    } else if (err?.code === 11000) {
      status = 409;
      const field = Object.keys(err.keyPattern ?? {})[0] ?? 'value';
      body = { code: 'CONFLICT', message: `That ${field} is already in use.` };
    } else if (err instanceof mongoose.Error.ValidationError) {
      status = 400;
      body = {
        code: 'VALIDATION_ERROR',
        message: 'Some fields are invalid.',
        details: Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
      };
    } else if (err instanceof mongoose.Error.CastError) {
      status = 400;
      body = { code: 'VALIDATION_ERROR', message: 'Invalid identifier.' };
    } else {
      // Unexpected: log the detail, return nothing internal.
      logger.error('unhandled error', {
        requestId: req.requestId,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      body = { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' };
    }

    if (res.headersSent) return;
    res.status(status).json({ error: { ...body, requestId: req.requestId } });
  };
}

import { changePasswordSchema, loginSchema, registerSchema, registrationStatusSchema, updatePreferencesSchema } from '@spera-tea/shared';
import type { RequestHandler } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';
import type { AppDeps } from '../http/context.js';
import { publicRoute, sessionRoute, type RouteDef } from '../http/route.js';
import { buildMe, changePassword, login, updatePreferences } from '../services/auth.js';
import { register, registrationOptions, registrationStatus } from '../services/registration.js';
import { revokeSession } from '../services/sessions.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function limiter(limit: number, keyGenerator?: (req: Parameters<RequestHandler>[0]) => string): RequestHandler {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a few minutes and try again.')),
  });
}

export function authRoutes(deps: AppDeps): RouteDef[] {
  // In-memory stores: correct for a single API instance. Use a shared store if the API is scaled out.
  const loginPerIp = limiter(20);
  const loginPerAccount = limiter(5, (req) => {
    const email: unknown = req.body?.email;
    return typeof email === 'string' && email.length <= 254
      ? `email:${email.trim().toLowerCase()}`
      : `ip:${ipKeyGenerator(req.ip ?? '')}`;
  });
  const passwordChangePerIp = limiter(10);
  // Every sign-up counts (successful ones too): at most 5 per address per hour.
  const registerPerIp = rateLimit({
    windowMs: 4 * FIFTEEN_MINUTES,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many sign-ups from this network. Please try again later.')),
  });

  const setCookie = (res: Parameters<RequestHandler>[1], token: string, expiresAt: Date) =>
    res.cookie(deps.cookieName, token, {
      httpOnly: true,
      secure: deps.cookieSecure,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });

  return [
    publicRoute({
      method: 'get',
      path: '/auth/register/options',
      tag: 'Auth',
      summary: 'Departments and the roles an administrator opened for self-registration.',
      async handler() {
        return { body: await registrationOptions() };
      },
    }),
    publicRoute({
      method: 'post',
      path: '/auth/register',
      tag: 'Auth',
      summary: 'Self-registration: creates a PENDING account that an administrator must approve. Does not sign in.',
      body: registerSchema,
      before: [registerPerIp],
      async handler({ req, body, deps }) {
        return { status: 201, body: await register(body, deps, req) };
      },
    }),
    publicRoute({
      method: 'post',
      path: '/auth/register/status',
      tag: 'Auth',
      summary: 'With the private key from sign-up: is that account still waiting, approved or rejected?',
      body: registrationStatusSchema,
      async handler({ body }) {
        return { body: await registrationStatus(body.token) };
      },
    }),
    publicRoute({
      method: 'post',
      path: '/auth/login',
      tag: 'Auth',
      summary: 'Sign in with email and password; sets the session cookie.',
      body: loginSchema,
      before: [loginPerIp, loginPerAccount],
      async handler({ req, res, body, deps }) {
        const { token, expiresAt, me } = await login(body, deps, req);
        // Session fixation defence: any session the browser already had is discarded.
        if (req.auth) await revokeSession(req.auth.tokenHash);
        setCookie(res, token, expiresAt);
        return { body: me };
      },
    }),
    publicRoute({
      method: 'post',
      path: '/auth/logout',
      tag: 'Auth',
      summary: 'Sign out: revokes the current session and clears the cookie. Idempotent.',
      async handler({ req, res, deps }) {
        if (req.auth) await revokeSession(req.auth.tokenHash);
        res.clearCookie(deps.cookieName, { path: '/', httpOnly: true, secure: deps.cookieSecure, sameSite: 'lax' });
        return undefined;
      },
    }),
    sessionRoute({
      method: 'get',
      path: '/auth/me',
      tag: 'Auth',
      summary: 'The signed-in user, department, active roles and effective permissions.',
      allowPasswordChangeRequired: true,
      async handler({ auth }) {
        return { body: await buildMe(auth) };
      },
    }),
    sessionRoute({
      method: 'put',
      path: '/auth/me/preferences',
      tag: 'Auth',
      summary: 'Save own preferences (language). Any signed-in user, whatever their roles.',
      allowPasswordChangeRequired: true,
      body: updatePreferencesSchema,
      async handler({ auth, body }) {
        return { body: await updatePreferences(auth, body) };
      },
    }),
    sessionRoute({
      method: 'post',
      path: '/auth/change-password',
      tag: 'Auth',
      summary: 'Change own password; signs out all other sessions.',
      body: changePasswordSchema,
      allowPasswordChangeRequired: true,
      before: [passwordChangePerIp],
      async handler({ req, auth, body, deps }) {
        await changePassword(auth, body, deps.hasher, req);
        return undefined;
      },
    }),
  ];
}

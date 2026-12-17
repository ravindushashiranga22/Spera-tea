import type { PermissionCode } from '@spera-tea/shared';
import { objectIdSchema } from '@spera-tea/shared';
import type { Request, RequestHandler, Response, Router } from 'express';
import { z } from 'zod';
import { AppError, forbidden, unauthenticated } from '../lib/errors.js';
import type { AuthContext } from '../services/authContext.js';
import type { AppDeps } from './context.js';

/**
 * Declarative routes. Each definition drives, in one place: authentication, password-change gate,
 * permission check, input validation, the handler, and the OpenAPI document (src/http/openapi.ts).
 */

export interface RouteContext<TBody, TQuery, TParams, TAuth> {
  req: Request;
  res: Response;
  deps: AppDeps;
  auth: TAuth;
  body: TBody;
  query: TQuery;
  params: TParams;
}

export type RouteResult = { status?: number; body?: unknown } | undefined;

interface BaseRoute<TBody, TQuery, TParams> {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  tag: string;
  summary: string;
  body?: z.ZodType<TBody, any>;
  query?: z.ZodType<TQuery, any>;
  params?: z.ZodType<TParams, any>;
  /** Extra middleware run before authentication (e.g. rate limiters). */
  before?: RequestHandler[];
}

export interface PublicRoute<TBody, TQuery, TParams> extends BaseRoute<TBody, TQuery, TParams> {
  auth: 'public';
  handler(ctx: RouteContext<TBody, TQuery, TParams, AuthContext | undefined>): Promise<RouteResult>;
}

export interface SessionRoute<TBody, TQuery, TParams> extends BaseRoute<TBody, TQuery, TParams> {
  auth: 'session';
  /** Caller needs ALL of these. */
  permissions?: PermissionCode[];
  /** Caller needs AT LEAST ONE of these. */
  anyPermission?: PermissionCode[];
  /** Reachable while the user must still change a temporary password. */
  allowPasswordChangeRequired?: boolean;
  handler(ctx: RouteContext<TBody, TQuery, TParams, AuthContext>): Promise<RouteResult>;
}

export type RouteDef = PublicRoute<any, any, any> | SessionRoute<any, any, any>;

export function publicRoute<TBody = undefined, TQuery = undefined, TParams = undefined>(
  def: Omit<PublicRoute<TBody, TQuery, TParams>, 'auth'>,
): RouteDef {
  return { ...def, auth: 'public' };
}

export function sessionRoute<TBody = undefined, TQuery = undefined, TParams = undefined>(
  def: Omit<SessionRoute<TBody, TQuery, TParams>, 'auth'>,
): RouteDef {
  return { ...def, auth: 'session' };
}

export const idParams = z.strictObject({ id: objectIdSchema });

function authorize(route: SessionRoute<unknown, unknown, unknown>, auth: AuthContext | undefined): AuthContext {
  if (!auth) throw unauthenticated();
  if (auth.user.mustChangePassword && !route.allowPasswordChangeRequired) {
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Please change your temporary password first.');
  }
  if (route.permissions && !route.permissions.every((p) => auth.permissions.has(p))) throw forbidden();
  if (route.anyPermission && !route.anyPermission.some((p) => auth.permissions.has(p))) throw forbidden();
  return auth;
}

export function mountRoutes(router: Router, routes: readonly RouteDef[], deps: AppDeps): void {
  for (const route of routes) {
    const handler: RequestHandler = async (req, res) => {
      const auth = route.auth === 'session' ? authorize(route, req.auth) : req.auth;
      // Validation happens after authorization so unauthorised callers learn nothing about the schema.
      const ctx = {
        req,
        res,
        deps,
        auth,
        params: route.params ? route.params.parse(req.params) : undefined,
        query: route.query ? route.query.parse(req.query ?? {}) : undefined,
        body: route.body ? route.body.parse(req.body ?? {}) : undefined,
      };
      const result = await route.handler(ctx as never);
      // A handler that wrote its own response (a picture) is done.
      if (res.headersSent) return;
      if (!result || result.body === undefined) {
        res.status(result?.status ?? 204).end();
      } else {
        res.status(result.status ?? 200).json(result.body);
      }
    };
    router[route.method](route.path, ...(route.before ?? []), handler);
  }
}

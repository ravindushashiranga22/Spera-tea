import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import type { AppDeps } from './http/context.js';
import {
  errorHandler,
  notFoundHandler,
  originCheck,
  requestId,
  requestLogger,
  sessionLoader,
} from './http/middleware.js';
import { buildOpenApi } from './http/openapi.js';
import { apiRateLimit } from './http/rateLimit.js';
import { mountRoutes, publicRoute, sessionRoute, type RouteDef } from './http/route.js';
import { departmentRoutes, employeeRoutes, roleRoutes } from './routes/admin.js';
import { notificationRoutes } from './routes/notifications.js';
import { habitRoutes } from './routes/habits.js';
import { realtimeRoutes } from './routes/realtime.js';
import { reportRoutes } from './routes/reports.js';
import { teaItemRoutes, teaRequestRoutes } from './routes/tea.js';
import { authRoutes } from './routes/auth.js';

export function buildRoutes(deps: AppDeps): RouteDef[] {
  const routes: RouteDef[] = [
    publicRoute({
      method: 'get',
      path: '/health',
      tag: 'Health',
      summary: 'Liveness and database connectivity.',
      async handler() {
        const up = mongoose.connection.readyState === 1;
        return { status: up ? 200 : 503, body: { status: up ? 'ok' : 'degraded', db: up ? 'up' : 'down' } };
      },
    }),
    ...authRoutes(deps),
    ...employeeRoutes(),
    ...roleRoutes(),
    ...departmentRoutes(),
    ...teaItemRoutes(),
    ...teaRequestRoutes(),
    ...notificationRoutes(),
    ...habitRoutes(),
    ...realtimeRoutes(),
    ...reportRoutes(),
  ];
  let openApi: unknown;
  routes.push(
    sessionRoute({
      method: 'get',
      path: '/openapi.json',
      tag: 'Docs',
      summary: 'This API description (signed-in users).',
      allowPasswordChangeRequired: true,
      async handler() {
        openApi ??= buildOpenApi(routes);
        return { body: openApi };
      },
    }),
  );
  return routes;
}

export function createApp(deps: AppDeps) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.env.TRUST_PROXY_HOPS);
  app.set('query parser', 'simple');

  app.use(requestId);
  app.use(requestLogger(deps.logger));
  app.use(helmet());
  app.use(express.json({ limit: '32kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use((_req, res, next) => {
    // API responses carry personal data: never cache them in shared or browser caches.
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(originCheck(deps.env.APP_ORIGIN));
  api.use(sessionLoader(deps));
  api.use(apiRateLimit(deps.env.API_RATE_LIMIT_PER_MINUTE));
  mountRoutes(api, buildRoutes(deps), deps);
  api.use(notFoundHandler);

  app.use('/api', api);
  app.use(notFoundHandler);
  app.use(errorHandler(deps.logger));
  return app;
}

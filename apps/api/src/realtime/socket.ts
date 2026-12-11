import type { Server as HttpServer } from 'node:http';
import { SOCKET_ERRORS, SOCKET_PATH } from '@spera-tea/shared';
import { Server, type Socket } from 'socket.io';
import type { AppDeps } from '../http/context.js';
import { loadAuthContext } from '../services/authContext.js';
import { consumeRealtimeTicket, hashToken, resolveSessionByHash } from '../services/sessions.js';
import { setRealtimeHub, type RealtimeHub } from './hub.js';

export const QUEUE_ROOM = 'queue:tea';
export const userRoom = (userId: string) => `user:${userId}`;

/** How often every socket's session and permissions are re-checked, as a safety net. */
const SWEEP_MS = 60_000;
/** Open sockets allowed per user (one per tab); more are refused to stop connection floods. */
export const MAX_SOCKETS_PER_USER = 10;

interface SocketData {
  userId: string;
  /** The session this socket belongs to; used to re-validate it later. Only the hash is kept. */
  tokenHash: string;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

type AuthResult = { ok: true; userId: string; tokenHash: string; inQueue: boolean } | { ok: false; reason: string };

async function authenticate(tokenHash: string | null, deps: AppDeps): Promise<AuthResult> {
  if (!tokenHash) return { ok: false, reason: SOCKET_ERRORS.unauthenticated };
  // Socket checks never extend the session: only the user's own API requests do.
  const session = await resolveSessionByHash(tokenHash, deps.sessions, { touch: false });
  if (!session) return { ok: false, reason: SOCKET_ERRORS.unauthenticated };
  const auth = await loadAuthContext(session.userId, session.tokenHash);
  if (!auth) return { ok: false, reason: SOCKET_ERRORS.unauthenticated };
  if (auth.user.mustChangePassword) return { ok: false, reason: SOCKET_ERRORS.passwordChangeRequired };
  return {
    ok: true,
    userId: String(auth.user._id),
    tokenHash: session.tokenHash,
    inQueue: auth.permissions.has('MANAGE_TEA_REQUESTS'),
  };
}

/**
 * Socket.IO on the API's HTTP server. Authentication reuses the HttpOnly session cookie when the web app
 * proxies /socket.io on its own domain, or a single-use ticket (POST /api/realtime/ticket) when the browser
 * connects straight to the API's domain (web app and API hosted separately, e.g. Vercel + Render). Rooms are
 * decided by the server from the user's current permissions; clients cannot send state-changing events
 * (no client event handlers are registered).
 */
export function attachRealtime(server: HttpServer, deps: AppDeps) {
  const io = new Server(server, {
    path: SOCKET_PATH,
    serveClient: false,
    // Only the web app's origin. Browsers always send Origin on WebSocket and cross-origin requests; a
    // missing Origin means same-origin polling or a non-browser client, neither of which can ride a victim's
    // cookie, so only a wrong Origin is refused (cross-site WebSocket hijacking defence).
    allowRequest: (req, cb) => {
      const origin = req.headers.origin;
      cb(null, origin === undefined || origin === deps.env.APP_ORIGIN);
    },
    // Long-polling from the web app's origin straight to the API (ticket mode). No cookies cross over.
    cors: { origin: deps.env.APP_ORIGIN, methods: ['GET', 'POST'], credentials: false },
    maxHttpBufferSize: 10_000,
    connectionStateRecovery: undefined,
  });

  // Transport-level refusals (wrong origin, bad handshake) happen before authentication.
  io.engine.on('connection_error', (err: { code: number; message: string; req?: { socket?: { remoteAddress?: string } } }) => {
    deps.logger.warn('socket connection error', { code: err.code, error: err.message, ip: err.req?.socket?.remoteAddress });
  });

  io.use(async (socket, next) => {
    try {
      const ticket: unknown = (socket.handshake.auth as Record<string, unknown> | undefined)?.ticket;
      const cookie = readCookie(socket.request.headers.cookie, deps.cookieName);
      const tokenHash = ticket !== undefined ? await consumeRealtimeTicket(ticket) : cookie ? hashToken(cookie) : null;
      const result = await authenticate(tokenHash, deps);
      if (!result.ok) {
        deps.logger.warn('socket refused', { reason: result.reason, ip: socket.handshake.address });
        return next(new Error(result.reason));
      }
      const open = io.of('/').adapter.rooms.get(userRoom(result.userId))?.size ?? 0;
      if (open >= MAX_SOCKETS_PER_USER) {
        deps.logger.warn('socket refused', { reason: SOCKET_ERRORS.tooManyConnections, userId: result.userId });
        return next(new Error(SOCKET_ERRORS.tooManyConnections));
      }
      const data: SocketData = { userId: result.userId, tokenHash: result.tokenHash };
      socket.data = data;
      await socket.join(userRoom(result.userId));
      if (result.inQueue) await socket.join(QUEUE_ROOM);
      next();
    } catch (err) {
      deps.logger.error('socket auth failed', { error: err instanceof Error ? err.message : String(err) });
      next(new Error(SOCKET_ERRORS.unauthenticated));
    }
  });

  const revalidate = async (sockets: Socket[]) => {
    await Promise.all(
      sockets.map(async (socket) => {
        const data = socket.data as SocketData;
        try {
          const result = await authenticate(data.tokenHash, deps);
          if (!result.ok || result.userId !== data.userId) {
            socket.disconnect(true);
            return;
          }
          if (result.inQueue) await socket.join(QUEUE_ROOM);
          else await socket.leave(QUEUE_ROOM);
        } catch (err) {
          deps.logger.error('socket revalidation failed', { error: err instanceof Error ? err.message : String(err) });
        }
      }),
    );
  };
  const all = () => [...io.of('/').sockets.values()];
  const fireAndForget = (p: Promise<unknown>) => void p.catch(() => undefined);

  const hub: RealtimeHub = {
    toQueue: (event, payload) => void io.to(QUEUE_ROOM).emit(event, payload),
    toUser: (userId, event, payload) => void io.to(userRoom(userId)).emit(event, payload),
    disconnectSession: (tokenHash) => {
      for (const s of all()) if ((s.data as SocketData).tokenHash === tokenHash) s.disconnect(true);
    },
    revalidateUser: (userId) => fireAndForget(revalidate(all().filter((s) => (s.data as SocketData).userId === userId))),
    revalidateAll: () => fireAndForget(revalidate(all())),
  };
  setRealtimeHub(hub);

  const sweep = setInterval(() => fireAndForget(revalidate(all())), SWEEP_MS);
  sweep.unref();

  return {
    io,
    /** Exposed for tests: waits until every socket has been re-checked. */
    revalidateNow: () => revalidate(all()),
    async close() {
      clearInterval(sweep);
      setRealtimeHub(null);
      await io.close();
    },
  };
}

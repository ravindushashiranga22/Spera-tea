import { createHash, randomBytes } from 'node:crypto';
import { realtime } from '../realtime/hub.js';
import type { Types } from 'mongoose';
import { RealtimeTicket, Session } from '../models/index.js';
import { REALTIME_TICKET_TTL_MS } from '../models/realtimeTicket.js';

export interface SessionConfig {
  idleMs: number;
  absoluteMs: number;
}

/** Refresh `lastSeenAt` / sliding expiry at most this often to avoid a write per request. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');

/** Session tokens: 256 bits from the OS CSPRNG (≈128-bit security even against Grover search). */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export async function createSession(
  userId: Types.ObjectId,
  config: SessionConfig,
  meta: { ip?: string | undefined; userAgent?: string | undefined },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const absoluteExpiresAt = new Date(now + config.absoluteMs);
  const expiresAt = new Date(Math.min(now + config.idleMs, absoluteExpiresAt.getTime()));
  await Session.create({
    tokenHash: hashToken(token),
    userId,
    expiresAt,
    absoluteExpiresAt,
    lastSeenAt: new Date(now),
    ip: meta.ip?.slice(0, 64),
    userAgent: meta.userAgent?.slice(0, 300),
  });
  return { token, expiresAt };
}

/**
 * Returns the live session for a cookie value; null if invalid or expired. A user's own request slides
 * the idle expiry (`touch`); background checks (socket re-validation) must not, or an open tab would keep
 * an unattended session alive until its absolute limit.
 */
export async function resolveSession(token: string | undefined, config: SessionConfig, options: { touch?: boolean } = {}) {
  if (!token || !TOKEN_PATTERN.test(token)) return null;
  return resolveSessionByHash(hashToken(token), config, options);
}

/** As resolveSession, from the stored hash (live connections keep only the hash, never the token). */
export async function resolveSessionByHash(tokenHash: string, config: SessionConfig, options: { touch?: boolean } = {}) {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) return null;
  const session = await Session.findOne({ tokenHash }).lean();
  const now = Date.now();
  // The TTL monitor runs about once a minute, so expiry is also checked here.
  if (!session || session.expiresAt.getTime() <= now) return null;
  if (options.touch !== false && now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    const expiresAt = new Date(Math.min(now + config.idleMs, session.absoluteExpiresAt.getTime()));
    await Session.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date(now), expiresAt } });
  }
  return { tokenHash, userId: session.userId };
}

export async function revokeSession(tokenHash: string): Promise<void> {
  await Session.deleteOne({ tokenHash });
  realtime().disconnectSession(tokenHash);
}

/** Revokes all sessions of a user, optionally keeping one (the caller's own). */
export async function revokeUserSessions(userId: Types.ObjectId | string, exceptTokenHash?: string): Promise<number> {
  const filter = exceptTokenHash ? { userId, tokenHash: { $ne: exceptTokenHash } } : { userId };
  const res = await Session.deleteMany(filter);
  // Sockets opened with the revoked sessions are re-checked and dropped.
  realtime().revalidateUser(String(userId));
  return res.deletedCount;
}

// ------------------------------------------------------------------------------- live-connection tickets

const TICKET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Issues a single-use, 60-second ticket standing for the caller's session (see models/realtimeTicket.ts). */
export async function issueRealtimeTicket(tokenHash: string): Promise<{ ticket: string; expiresAt: string }> {
  const ticket = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + REALTIME_TICKET_TTL_MS);
  await RealtimeTicket.create({ ticketHash: hashToken(ticket), tokenHash, expiresAt });
  return { ticket, expiresAt: expiresAt.toISOString() };
}

/** Uses up a ticket: returns the session's token hash, or null if unknown, already used or expired. */
export async function consumeRealtimeTicket(ticket: unknown): Promise<string | null> {
  if (typeof ticket !== 'string' || !TICKET_PATTERN.test(ticket)) return null;
  const doc = await RealtimeTicket.findOneAndDelete({ ticketHash: hashToken(ticket), expiresAt: { $gt: new Date() } }).lean();
  return doc?.tokenHash ?? null;
}

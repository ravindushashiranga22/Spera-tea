import { z } from 'zod';

/**
 * Push services the browsers we support deliver through. The API only ever sends to these hosts, so a
 * crafted subscription cannot make the server call an arbitrary (internal) address.
 */
export const PUSH_SERVICE_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge on Android, Samsung Internet, Opera, Brave
  'updates.push.services.mozilla.com', // Firefox
  '.push.apple.com', // Safari on macOS, iPhone and iPad (web.push.apple.com)
  '.notify.windows.com', // Edge on Windows
] as const;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  // https, then a plain host name (no port, no user:password@), then a path, query or the end.
  const m = /^https:\/\/([A-Za-z0-9.-]+)(?:[/?#]|$)/.exec(endpoint);
  if (!m || /\s/.test(endpoint)) return false;
  const host = m[1]!.toLowerCase();
  return PUSH_SERVICE_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) && host.length > h.length : host === h));
}

/** base64url text that decodes to exactly `bytes` bytes. */
const base64urlBytes = (bytes: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, 'must be base64url')
    .refine((v) => {
      const clean = v.replace(/=+$/, '');
      return Math.floor((clean.length * 3) / 4) === bytes;
    }, `must encode ${bytes} bytes`);

export const pushEndpointSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(isAllowedPushEndpoint, 'is not a supported push service address');

/** The browser's PushSubscription.toJSON(), as sent by the web app. */
export const pushSubscribeSchema = z.strictObject({
  endpoint: pushEndpointSchema,
  expirationTime: z.number().nullable().optional(),
  keys: z.strictObject({
    /** The browser's P-256 public key (uncompressed point, 65 bytes). */
    p256dh: base64urlBytes(65),
    /** The shared authentication secret (16 bytes). */
    auth: base64urlBytes(16),
  }),
});
export type PushSubscribeInput = z.infer<typeof pushSubscribeSchema>;

export const pushUnsubscribeSchema = z.strictObject({ endpoint: pushEndpointSchema });

export interface PushConfigDto {
  /** False when the server has no VAPID keys configured: the web app then hides the push option. */
  enabled: boolean;
  /** The VAPID public key (base64url) for PushManager.subscribe(); null when disabled. */
  publicKey: string | null;
}

/** What the service worker receives in each push message. */
export interface PushPayload {
  title: string;
  body?: string;
  /** Page to open when the notification is tapped (same-origin path). */
  url: string;
  /** Notifications with the same tag replace each other (one per request). */
  tag?: string;
  /** The order the notification is about, so a tap can open it (docs/order-seen.md). */
  requestId?: string;
}

/** The part of web-push 4 (an ES module without bundled types) that the API uses. */
declare module 'web-push' {
  export interface PushSubscriptionTarget {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }
  export interface SendOptions {
    TTL?: number;
    urgency?: 'very-low' | 'low' | 'normal' | 'high';
    topic?: string;
    timeout?: number;
    vapidDetails?: { subject: string; publicKey: string; privateKey: string };
  }
  export interface SendResult {
    statusCode: number;
    body: string;
    headers: Record<string, string>;
  }
  export function sendNotification(subscription: PushSubscriptionTarget, payload?: string | Buffer | null, options?: SendOptions): Promise<SendResult>;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export class WebPushError extends Error {
    statusCode: number;
    headers: Record<string, string>;
    body: string;
    endpoint: string;
  }
}

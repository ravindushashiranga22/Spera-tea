import { Schema, model, type InferSchemaType } from 'mongoose';

/** How long a live-connection ticket can be used. */
export const REALTIME_TICKET_TTL_MS = 60_000;

/**
 * A single-use ticket that lets the browser open the live connection directly to the API's own address
 * (when the web app and API are on different domains, the session cookie is not sent there). It stands for
 * the session that asked for it; only its SHA-256 is stored, and it is deleted when used or expired.
 */
const realtimeTicketSchema = new Schema(
  {
    ticketHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    /** The session the ticket was issued to (sessions.tokenHash). */
    tokenHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    expiresAt: { type: Date, required: true },
  },
  { collection: 'realtime_tickets' },
);
realtimeTicketSchema.index({ ticketHash: 1 }, { unique: true });
realtimeTicketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RealtimeTicketDoc = InferSchemaType<typeof realtimeTicketSchema>;
export const RealtimeTicket = model('RealtimeTicket', realtimeTicketSchema);

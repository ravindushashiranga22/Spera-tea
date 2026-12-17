import type { Connection } from 'mongoose';

/**
 * Ordered schema-evolution scripts (docs/database.md#schema-evolution).
 * Rules: never edit or reorder an applied migration; make `up` idempotent; destructive changes need
 * explicit approval and a verified backup first.
 */
export interface MigrationScript {
  id: string;
  description: string;
  up(connection: Connection): Promise<void>;
}

export const migrations: readonly MigrationScript[] = [
  {
    // Approved by the product owner on 2026-12-17 (docs/order-seen.md#orders-seen-before-this-rule). Changes data:
    // only orders still Waiting that the tea shop had already seen. Nothing is deleted.
    id: '2026-12-17-accept-seen-waiting-orders',
    description:
      'Orders still Waiting but already seen by the tea shop become Accepted, as accepted by the tea maker who saw them, at the time they saw them.',
    async up(connection) {
      // Idempotent: once Accepted they no longer match. One update, so the history entry and the status move together.
      await connection.collection('teaRequests').updateMany({ status: 'PENDING', seenAt: { $ne: null }, seenBy: { $ne: null } }, [
        {
          $set: {
            status: 'ACCEPTED',
            assignedTo: { $ifNull: ['$assignedTo', '$seenBy'] },
            completedAt: '$seenAt',
            updatedAt: '$$NOW',
            statusHistory: { $concatArrays: ['$statusHistory', [{ from: 'PENDING', to: 'ACCEPTED', by: '$seenBy', at: '$seenAt' }]] },
          },
        },
      ]);
    },
  },
];

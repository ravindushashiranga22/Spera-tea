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

export const migrations: readonly MigrationScript[] = [];

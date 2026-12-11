import { Schema, model } from 'mongoose';

const migrationSchema = new Schema(
  {
    _id: { type: String, required: true },
    appliedAt: { type: Date, required: true },
  },
  { collection: 'migrations', versionKey: false },
);

export const Migration = model('Migration', migrationSchema);

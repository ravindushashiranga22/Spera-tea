import { Schema, model, type ClientSession } from 'mongoose';

const counterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
  },
  { collection: 'counters', versionKey: false },
);

export const Counter = model('Counter', counterSchema);

/** Atomically returns the next value of a named sequence (safe under concurrency). */
export async function nextSequence(name: string, session?: ClientSession): Promise<number> {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    // No explicit session: inside connection.transaction() the ambient session is joined automatically.
    { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) },
  ).lean();
  if (!doc) throw new Error(`Counter ${name} could not be incremented`);
  return doc.seq;
}

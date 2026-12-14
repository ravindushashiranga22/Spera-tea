import { HABIT_NUDGE_STATUSES, HABIT_PATTERNS, LIMITS } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';
import { jsonOptions, localizedExtras } from './common.js';

/** Nudges are only useful on their own day; keep them a little longer for troubleshooting. */
export const HABIT_NUDGE_RETENTION_SECONDS = 35 * 24 * 60 * 60;

/**
 * One "your usual drink?" suggestion for one person on one office-local day (docs/habit-nudges.md).
 * The unique index on (userId, day, habitKey) is the guard that stops the same suggestion being sent twice,
 * even if two API instances run the check at the same moment.
 */
const habitNudgeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    /** Office-local date, YYYY-MM-DD. */
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    /** `${teaItemId}@${minuteOfDay}`. */
    habitKey: { type: String, required: true, maxlength: 60 },
    minuteOfDay: { type: Number, required: true, min: 0, max: 1439 },
    pattern: { type: String, enum: HABIT_PATTERNS, required: true },
    /** What was suggested, as a snapshot of the menu item at the time. */
    suggestion: {
      type: new Schema(
        {
          teaItemId: { type: Schema.Types.ObjectId, ref: 'TeaItem', required: true },
          name: { type: String, required: true, maxlength: LIMITS.teaItemNameMax },
          nameI18n: { type: localizedExtras(LIMITS.teaItemNameMax), default: undefined },
          quantity: { type: Number, required: true, min: 1, max: LIMITS.quantityPerItemMax },
          instructions: { type: String, trim: true, maxlength: LIMITS.instructionsMax },
        },
        { _id: false },
      ),
      required: true,
    },
    status: { type: String, enum: HABIT_NUDGE_STATUSES, default: 'SENT', required: true },
    /** The order placed from this suggestion. */
    requestId: { type: Schema.Types.ObjectId, ref: 'TeaRequest' },
    closedAt: { type: Date },
  },
  { collection: 'habitNudges', timestamps: true, toJSON: jsonOptions() },
);
habitNudgeSchema.index({ userId: 1, day: 1, habitKey: 1 }, { unique: true });
habitNudgeSchema.index({ createdAt: 1 }, { expireAfterSeconds: HABIT_NUDGE_RETENTION_SECONDS });

export type HabitNudgeDoc = InferSchemaType<typeof habitNudgeSchema>;
export const HabitNudge = model('HabitNudge', habitNudgeSchema);

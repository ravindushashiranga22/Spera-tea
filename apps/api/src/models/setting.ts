import { LIMITS } from '@spera-tea/shared';
import { Schema, model, type InferSchemaType } from 'mongoose';

export const GLOBAL_SETTINGS_ID = 'global';

const settingSchema = new Schema(
  {
    _id: { type: String, required: true, enum: [GLOBAL_SETTINGS_ID] },
    maxOpenRequestsPerUser: {
      type: Number,
      required: true,
      min: 1,
      max: LIMITS.maxOpenRequestsPerUserMax,
      validate: { validator: Number.isInteger, message: 'Must be an integer' },
    },
    notificationSoundDefault: { type: Boolean, required: true },
    requestCutoffMessage: { type: String, trim: true, maxlength: 200 },
    // Habit nudges (docs/habit-nudges.md). Not required: settings saved before this feature fall back to
    // DEFAULT_SETTINGS when read, so no data migration is needed.
    habitNudgesEnabled: { type: Boolean },
    officeTimeZone: { type: String, trim: true, maxlength: 64 },
    officeWeekdaysOnly: { type: Boolean },
    officeStartHour: { type: Number, min: 0, max: 23, validate: { validator: Number.isInteger, message: 'Must be an integer' } },
    officeEndHour: { type: Number, min: 1, max: 24, validate: { validator: Number.isInteger, message: 'Must be an integer' } },
  },
  { collection: 'settings', timestamps: true },
);

export type SettingDoc = InferSchemaType<typeof settingSchema>;
export const Setting = model('Setting', settingSchema);

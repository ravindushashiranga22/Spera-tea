import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { optionalText } from './common.js';
import { isValidTimeZone } from './habits.js';

export const settingsSchema = z.strictObject({
  maxOpenRequestsPerUser: z.number().int().min(1).max(LIMITS.maxOpenRequestsPerUserMax),
  notificationSoundDefault: z.boolean(),
  requestCutoffMessage: optionalText(200),
  /** Suggest people's usual drink when they have not ordered it (docs/habit-nudges.md). */
  habitNudgesEnabled: z.boolean(),
  /** IANA time zone of the office; habit times and "today" are counted in it. */
  officeTimeZone: z.string().trim().refine(isValidTimeZone, 'is not a known time zone'),
  /** Suggestions only on Monday to Friday. */
  officeWeekdaysOnly: z.boolean(),
  /** Suggestions only from this hour (inclusive) ... */
  officeStartHour: z.number().int().min(0).max(23),
  /** ... until this hour (exclusive). Must be later than the start hour. */
  officeEndHour: z.number().int().min(1).max(24),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  maxOpenRequestsPerUser: 2,
  notificationSoundDefault: true,
  requestCutoffMessage: undefined,
  habitNudgesEnabled: true,
  officeTimeZone: 'Asia/Colombo',
  officeWeekdaysOnly: true,
  officeStartHour: 7,
  officeEndHour: 18,
};

export const updateSettingsSchema = settingsSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

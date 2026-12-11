import { z } from 'zod';
import { LIMITS } from '../limits.js';
import { optionalText } from './common.js';

export const settingsSchema = z.strictObject({
  maxOpenRequestsPerUser: z.number().int().min(1).max(LIMITS.maxOpenRequestsPerUserMax),
  notificationSoundDefault: z.boolean(),
  requestCutoffMessage: optionalText(200),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  maxOpenRequestsPerUser: 2,
  notificationSoundDefault: true,
  requestCutoffMessage: undefined,
};

export const updateSettingsSchema = settingsSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

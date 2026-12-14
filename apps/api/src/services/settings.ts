import { DEFAULT_SETTINGS, isValidTimeZone, type Settings } from '@spera-tea/shared';
import type { Request } from 'express';
import { badRequest } from '../lib/errors.js';
import { GLOBAL_SETTINGS_ID, Setting } from '../models/index.js';
import { audit, diff } from './audit.js';
import type { AuthContext } from './authContext.js';
import { inTransaction } from './rbac.js';

export type SettingsDto = Omit<Settings, 'requestCutoffMessage'> & { requestCutoffMessage?: string; updatedAt: string | null };

interface SettingLike {
  maxOpenRequestsPerUser: number;
  notificationSoundDefault: boolean;
  requestCutoffMessage?: string | null;
  habitNudgesEnabled?: boolean | null;
  officeTimeZone?: string | null;
  officeWeekdaysOnly?: boolean | null;
  officeStartHour?: number | null;
  officeEndHour?: number | null;
  updatedAt?: Date;
}

const toDto = (s: SettingLike | null): SettingsDto => ({
  maxOpenRequestsPerUser: s?.maxOpenRequestsPerUser ?? DEFAULT_SETTINGS.maxOpenRequestsPerUser,
  notificationSoundDefault: s?.notificationSoundDefault ?? DEFAULT_SETTINGS.notificationSoundDefault,
  ...(s?.requestCutoffMessage ? { requestCutoffMessage: s.requestCutoffMessage } : {}),
  // Settings saved before habit nudges existed have none of these: use the defaults.
  habitNudgesEnabled: s?.habitNudgesEnabled ?? DEFAULT_SETTINGS.habitNudgesEnabled,
  officeTimeZone: s?.officeTimeZone && isValidTimeZone(s.officeTimeZone) ? s.officeTimeZone : DEFAULT_SETTINGS.officeTimeZone,
  officeWeekdaysOnly: s?.officeWeekdaysOnly ?? DEFAULT_SETTINGS.officeWeekdaysOnly,
  officeStartHour: s?.officeStartHour ?? DEFAULT_SETTINGS.officeStartHour,
  officeEndHour: s?.officeEndHour ?? DEFAULT_SETTINGS.officeEndHour,
  updatedAt: s?.updatedAt ? s.updatedAt.toISOString() : null,
});

/** Settings hold no secrets; every signed-in user may read them (the web app uses them for defaults). */
export async function getSettings(): Promise<SettingsDto> {
  return toDto(await Setting.findById(GLOBAL_SETTINGS_ID).lean<SettingLike>());
}

export async function updateSettings(actor: AuthContext, input: Partial<Settings>, req: Request): Promise<SettingsDto> {
  const doc = await inTransaction(async () => {
    const before = toDto(await Setting.findById(GLOBAL_SETTINGS_ID).lean<SettingLike>());
    const start = input.officeStartHour ?? before.officeStartHour;
    const end = input.officeEndHour ?? before.officeEndHour;
    if (start >= end) {
      throw badRequest('Office hours must end after they start.', [
        { path: input.officeEndHour !== undefined ? 'officeEndHour' : 'officeStartHour', message: 'Must end after the start hour' },
      ]);
    }
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value === undefined) unset[key] = 1; // an emptied text field clears the setting
      else set[key] = value;
    }
    const updated = await Setting.findOneAndUpdate(
      { _id: GLOBAL_SETTINGS_ID },
      {
        $set: set,
        ...(Object.keys(unset).length ? { $unset: unset } : {}),
        // First write on a database that was never seeded: start from the defaults.
        $setOnInsert: Object.fromEntries(
          Object.entries(DEFAULT_SETTINGS).filter(([k, v]) => v !== undefined && !(k in input)),
        ),
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean<SettingLike>();
    const after = toDto(updated);
    const { updatedAt: _a, ...b } = before;
    const { updatedAt: _b, ...a } = after;
    await audit(req, {
      actorId: actor.user._id,
      action: 'SETTINGS_UPDATED',
      targetType: 'settings',
      targetId: GLOBAL_SETTINGS_ID,
      changes: diff(b, { ...Object.fromEntries(Object.keys(input).map((k) => [k, undefined])), ...a }),
    });
    return updated;
  });
  return toDto(doc);
}

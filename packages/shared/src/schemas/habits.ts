import { z } from 'zod';
import type { LocalizedExtras } from '../i18n.js';

/**
 * Order habits and the "missed routine" nudge. See docs/habit-nudges.md.
 *
 * A habit is the same drink ordered at about the same time of day on at least `minDays` different days in
 * the last `lookbackDays`. When the habit's time has passed by `nudgeAfterMinutes` and the person has not
 * ordered anything since shortly before it, they get one gentle suggestion for that day. Nothing is ever
 * ordered without them confirming it.
 */
export const HABIT_RULES = {
  /** Orders older than this are ignored. */
  lookbackDays: 30,
  /** Distinct days a drink must be ordered around the same time to count as a habit. */
  minDays: 3,
  /** Orders within this many minutes of the habit time belong to it (so a habit spans ±45 minutes). */
  windowMinutes: 45,
  /** Wait this long after the habit time before suggesting it (people are often a little late). */
  nudgeAfterMinutes: 15,
  /** After this many minutes past the habit time the suggestion is stale and is not sent. */
  nudgeUntilMinutes: 45,
  /** How often the server looks for missed habits. */
  checkIntervalMinutes: 5,
  /** Habit times are rounded to this many minutes (8:03 shows as 8:05). */
  roundToMinutes: 5,
} as const;

/** WEEKDAYS: every order behind the habit was on Monday to Friday, so it is not suggested at weekends. */
export const HABIT_PATTERNS = ['WEEKDAYS', 'ALL'] as const;
export type HabitPattern = (typeof HABIT_PATTERNS)[number];

/** SENT: waiting for the person. ORDERED: they confirmed (requestId set). DISMISSED: "Not today". */
export const HABIT_NUDGE_STATUSES = ['SENT', 'ORDERED', 'DISMISSED'] as const;
export type HabitNudgeStatus = (typeof HABIT_NUDGE_STATUSES)[number];

export interface HabitSuggestionDto {
  teaItemId: string;
  name: string;
  nameI18n?: LocalizedExtras;
  quantity: number;
  instructions?: string;
}

export interface HabitDto extends HabitSuggestionDto {
  /** Minutes after midnight in the office time zone (480 = 08:00). */
  minuteOfDay: number;
  /** Distinct days the drink was ordered around this time in the look-back period. */
  days: number;
  pattern: HabitPattern;
}

export interface MyHabitsDto {
  /** False when the person switched suggestions off for themselves. */
  enabled: boolean;
  /** False when an administrator switched the feature off for everyone. */
  officeEnabled: boolean;
  habits: HabitDto[];
}

export interface HabitNudgeDto {
  id: string;
  /** Office-local date, YYYY-MM-DD. */
  day: string;
  status: HabitNudgeStatus;
  minuteOfDay: number;
  pattern: HabitPattern;
  suggestion: HabitSuggestionDto;
  requestId?: string;
  createdAt: string;
}

export const habitPreferencesSchema = z.strictObject({ enabled: z.boolean() });
export type HabitPreferencesInput = z.infer<typeof habitPreferencesSchema>;

/** "08:05" from 485. */
export function formatMinuteOfDay(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** True for an IANA time zone name this runtime knows (e.g. "Asia/Colombo"). */
export function isValidTimeZone(tz: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

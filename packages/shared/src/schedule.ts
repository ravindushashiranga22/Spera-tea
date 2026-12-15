import { localParts } from './officeTime.js';

/**
 * Preferred delivery times ("for 09:00" instead of "as soon as possible"). See docs/scheduled-orders.md.
 * A time must be later today in the office's time zone, inside office hours, and at least
 * `minLeadMinutes` away (anything sooner is simply an ASAP order).
 */
export const SCHEDULE_RULES = {
  /** The earliest choosable time is this far from now. */
  minLeadMinutes: 10,
  /** Times are offered in steps of this many minutes. */
  stepMinutes: 5,
  /** The tea shop is reminded, and the card shows "Due soon", this long before the time. */
  reminderMinutes: 15,
  /** "Due now" lasts this long after the time; after that the order is "Late". */
  graceMinutes: 5,
  /** How often the server looks for orders to remind the tea shop about. */
  checkIntervalSeconds: 60,
} as const;

/** Quick choices shown in the order form (office-local), when still possible today. */
export const SCHEDULE_PRESETS = ['09:00', '10:30', '12:00', '15:00', '16:00'] as const;

export interface OfficeHours {
  timeZone: string;
  /** 0-23 */
  startHour: number;
  /** 1-24, later than startHour */
  endHour: number;
}

export type ScheduleProblem = 'NOT_TODAY' | 'TOO_SOON' | 'OUTSIDE_HOURS';

/** Why `when` cannot be a delivery time right now, or null when it can. Same rule on server and browser. */
export function scheduleProblem(when: Date, now: Date, office: OfficeHours): ScheduleProblem | null {
  const at = localParts(when, office.timeZone);
  const today = localParts(now, office.timeZone);
  if (at.day !== today.day) return 'NOT_TODAY';
  if (when.getTime() < now.getTime() + SCHEDULE_RULES.minLeadMinutes * 60_000) return 'TOO_SOON';
  if (at.minute < office.startHour * 60 || at.minute > office.endHour * 60) return 'OUTSIDE_HOURS';
  return null;
}

export type ScheduleState = 'UPCOMING' | 'DUE_SOON' | 'DUE_NOW' | 'LATE';

/** Where a timed order stands against the clock (only meaningful while it is unfinished). */
export function scheduleState(scheduledFor: Date | string, now: Date): ScheduleState {
  const diff = new Date(scheduledFor).getTime() - now.getTime();
  if (diff > SCHEDULE_RULES.reminderMinutes * 60_000) return 'UPCOMING';
  if (diff > 0) return 'DUE_SOON';
  if (diff >= -SCHEDULE_RULES.graceMinutes * 60_000) return 'DUE_NOW';
  return 'LATE';
}

/** "HH:MM" in the office's time zone. */
export function formatOfficeTime(when: Date | string, timeZone: string): string {
  const m = localParts(new Date(when), timeZone).minute;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

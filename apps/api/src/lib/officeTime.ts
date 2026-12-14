/**
 * Office-local calendar parts of an instant, using the runtime's time-zone data (no extra library).
 * Habit times and "today" are always counted in the office's time zone from settings, never in the
 * server's own zone (Render runs in UTC).
 */
export interface LocalParts {
  /** YYYY-MM-DD */
  day: string;
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
  /** Minutes after local midnight, 0-1439. */
  minute: number;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatters.set(tz, f);
  }
  return f;
}

export function localParts(date: Date, tz: string): LocalParts {
  const p: Record<string, string> = {};
  for (const part of formatter(tz).formatToParts(date)) p[part.type] = part.value;
  const hour = Number(p.hour) % 24;
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: WEEKDAYS.indexOf(p.weekday ?? ''), minute: hour * 60 + Number(p.minute) };
}

export const isWeekend = (weekday: number) => weekday === 0 || weekday === 6;

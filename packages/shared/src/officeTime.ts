/**
 * Office-local calendar parts of an instant, using the runtime's time-zone data (no extra library). Habit
 * times, delivery times and "today" are always counted in the office's time zone from settings, never in
 * the server's own zone (Render runs in UTC) or the browser's.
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

/**
 * The instant at `minute` minutes after midnight on office-local `day` (YYYY-MM-DD) in `tz`. Found by
 * guessing in UTC and correcting by the zone's offset (twice, which settles daylight-saving edges).
 */
export function officeDateTime(day: string, minute: number, tz: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const wanted = Date.UTC(y, m - 1, d, Math.floor(minute / 60), minute % 60);
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    const [py, pm, pd] = p.day.split('-').map(Number) as [number, number, number];
    const seen = Date.UTC(py, pm - 1, pd, Math.floor(p.minute / 60), p.minute % 60);
    guess += wanted - seen;
  }
  return new Date(guess);
}

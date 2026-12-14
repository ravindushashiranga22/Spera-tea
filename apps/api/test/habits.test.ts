import { describe, expect, it } from 'vitest';
import { localParts } from '../src/lib/officeTime.js';
import { type HabitOrder, detectHabits, withinOfficeHours } from '../src/services/habits.js';
import type { SettingsDto } from '../src/services/settings.js';

// Asia/Colombo is UTC+05:30 all year (no daylight saving), which keeps these fixtures exact.
const TZ = 'Asia/Colombo';
const at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);
// Monday 14 December 2026, 08:20 in Colombo.
const NOW = at('2026-12-14', '08:20');
const COFFEE = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const MILK = 'bbbbbbbbbbbbbbbbbbbbbbbb';

const order = (day: string, time: string, item = COFFEE, extra: Partial<HabitOrder> & { quantity?: number } = {}): HabitOrder => ({
  createdAt: at(day, time),
  status: extra.status ?? 'DELIVERED',
  items: [{ teaItemId: item, name: item === COFFEE ? 'Black Coffee' : 'Milk Tea', quantity: extra.quantity ?? 1 }],
  instructions: extra.instructions ?? null,
});
const detect = (orders: HabitOrder[]) => detectHabits(orders, { timeZone: TZ, now: NOW });

describe('office time', () => {
  it('reads the local day, weekday and minute in the office time zone, not the server zone', () => {
    expect(localParts(NOW, TZ)).toEqual({ day: '2026-12-14', weekday: 1, minute: 8 * 60 + 20 });
    // 23:00 UTC on Sunday is already Monday 04:30 in Colombo.
    expect(localParts(new Date('2026-12-13T23:00:00Z'), TZ)).toEqual({ day: '2026-12-14', weekday: 1, minute: 4 * 60 + 30 });
  });

  it('allows suggestions only inside office hours and, when set, on weekdays', () => {
    const s = { officeTimeZone: TZ, officeWeekdaysOnly: true, officeStartHour: 7, officeEndHour: 18 } as SettingsDto;
    expect(withinOfficeHours(s, NOW)).toBe(true);
    expect(withinOfficeHours(s, at('2026-12-14', '06:59'))).toBe(false);
    expect(withinOfficeHours(s, at('2026-12-14', '18:00'))).toBe(false);
    expect(withinOfficeHours(s, at('2026-12-12', '09:00'))).toBe(false); // Saturday
    expect(withinOfficeHours({ ...s, officeWeekdaysOnly: false }, at('2026-12-12', '09:00'))).toBe(true);
  });
});

describe('habit detection', () => {
  it('finds a drink ordered around the same time on three weekdays', () => {
    const habits = detect([order('2026-12-09', '07:55'), order('2026-12-10', '08:05'), order('2026-12-11', '08:10')]);
    expect(habits).toEqual([
      expect.objectContaining({ teaItemId: COFFEE, name: 'Black Coffee', minuteOfDay: 8 * 60 + 5, days: 3, pattern: 'WEEKDAYS', quantity: 1 }),
    ]);
  });

  it('needs three different days: two days, or three cups on one morning, are not a habit', () => {
    expect(detect([order('2026-12-10', '08:00'), order('2026-12-11', '08:00')])).toEqual([]);
    expect(detect([order('2026-12-11', '08:00'), order('2026-12-11', '08:10'), order('2026-12-11', '08:20')])).toEqual([]);
  });

  it('ignores cancelled and rejected orders, orders older than 30 days and orders in the future', () => {
    const base = [order('2026-12-10', '08:00'), order('2026-12-11', '08:00')];
    expect(detect([...base, order('2026-12-09', '08:00', COFFEE, { status: 'CANCELLED' })])).toEqual([]);
    expect(detect([...base, order('2026-12-09', '08:00', COFFEE, { status: 'REJECTED' })])).toEqual([]);
    expect(detect([...base, order('2026-11-10', '08:00')])).toEqual([]);
    expect(detect([...base, order('2026-12-15', '08:00')])).toEqual([]);
    expect(detect([...base, order('2026-12-09', '08:00', COFFEE, { status: 'PENDING' })])).toHaveLength(1);
  });

  it('does not join orders more than 45 minutes apart', () => {
    expect(detect([order('2026-12-09', '07:00'), order('2026-12-10', '08:00'), order('2026-12-11', '09:00')])).toEqual([]);
  });

  it('finds a morning and an afternoon habit for the same drink', () => {
    const days = ['2026-12-08', '2026-12-09', '2026-12-10'];
    const habits = detect(days.flatMap((d) => [order(d, '08:00'), order(d, '15:00')]));
    expect(habits.map((h) => h.minuteOfDay)).toEqual([8 * 60, 15 * 60]);
  });

  it('keeps only the stronger of two drinks at the same time, so one tea break gets one suggestion', () => {
    const habits = detect([
      ...['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map((d) => order(d, '08:00', MILK)),
      ...['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => order(d, '08:10', COFFEE)),
    ]);
    expect(habits).toHaveLength(1);
    expect(habits[0]).toMatchObject({ teaItemId: MILK, days: 4 });
  });

  it('marks a habit with weekend orders as every day', () => {
    const habits = detect([order('2026-12-11', '08:00'), order('2026-12-12', '08:00'), order('2026-12-13', '08:00')]);
    expect(habits[0]?.pattern).toBe('ALL');
  });

  it('suggests the usual quantity and the latest note', () => {
    const habits = detect([
      order('2026-12-08', '08:00', COFFEE, { quantity: 2, instructions: 'No sugar' }),
      order('2026-12-09', '08:00', COFFEE, { quantity: 2 }),
      order('2026-12-10', '08:00', COFFEE, { quantity: 1, instructions: ' Less sugar ' }),
    ]);
    expect(habits[0]).toMatchObject({ quantity: 2, instructions: 'Less sugar' });
  });

  it('gives the same answer whatever order the orders come in', () => {
    const orders = [order('2026-12-09', '07:55'), order('2026-12-10', '08:05'), order('2026-12-11', '08:10'), order('2026-12-11', '15:00', MILK)];
    expect(detect([...orders].reverse())).toEqual(detect(orders));
  });
});

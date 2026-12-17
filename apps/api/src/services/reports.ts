import {
  MAX_REPORT_BUCKETS,
  SERVED_STATUSES,
  type DepartmentReportRow,
  type EmployeeReportRow,
  type ItemReportRow,
  type ReportGranularity,
  type ReportSummary,
  type StatusCounts,
  type TeaMakerReportRow,
  type TimeseriesPoint,
} from '@spera-tea/shared';
import { Types, type PipelineStage } from 'mongoose';
import { badRequest } from '../lib/errors.js';
import { TeaRequest, User } from '../models/index.js';

/**
 * Read-only aggregations for the admin dashboard. Requests are counted by when they were placed
 * (`createdAt`). Everything runs inside MongoDB; nothing here changes data.
 */

interface Range {
  from?: string | undefined;
  to?: string | undefined;
  departmentId?: string | undefined;
}

function requestMatch(q: Range): Record<string, unknown> {
  const createdAt: Record<string, Date> = {};
  if (q.from) createdAt.$gte = new Date(q.from);
  if (q.to) createdAt.$lte = new Date(q.to);
  return {
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
    ...(q.departmentId ? { 'requester.departmentId': new Types.ObjectId(q.departmentId) } : {}),
  };
}

const countIf = (cond: unknown) => ({ $sum: { $cond: [cond, 1, 0] } });
const isStatus = (s: string) => ({ $eq: ['$status', s] });
/**
 * Accepted is the end of an order (docs/order-seen.md), so it counts as served, with older orders that went on to
 * Preparing, Ready or Delivered. The report fields keep their names (`delivered`, `cupsDelivered`).
 */
const isServed = { $in: ['$status', [...SERVED_STATUSES]] };
const cups = { $sum: '$items.quantity' };
/** Time of the first status-history entry moving to `status`, or null. */
const reachedAt = (status: string) => ({
  $first: { $map: { input: { $filter: { input: '$statusHistory', cond: { $eq: ['$$this.to', status] } } }, in: '$$this.at' } },
});
const seconds = (later: unknown, earlier: unknown) => ({ $divide: [{ $subtract: [later, earlier] }, 1000] });
const roundOrNull = (v: number | null | undefined) => (v === null || v === undefined ? null : Math.round(v));

// --------------------------------------------------------------------------------------- summary

export async function reportSummary(q: Range): Promise<ReportSummary> {
  const userFilter = q.departmentId ? { departmentId: new Types.ObjectId(q.departmentId) } : {};
  const [totalEmployees, activeEmployees, [agg]] = await Promise.all([
    User.countDocuments(userFilter),
    User.countDocuments({ ...userFilter, status: 'ACTIVE' }),
    TeaRequest.aggregate<
      StatusCounts & { cupsDelivered: number; avgSecondsToAccept: number | null; avgSecondsToDeliver: number | null }
    >([
      { $match: requestMatch(q) },
      {
        $project: {
          status: 1,
          cups,
          toAccept: seconds(reachedAt('ACCEPTED'), '$createdAt'),
          toDeliver: seconds(reachedAt('DELIVERED'), '$createdAt'),
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: countIf(isStatus('PENDING')),
          // Nothing stays in progress or ready any more: Accepted ends an order.
          inProgress: { $sum: 0 },
          ready: { $sum: 0 },
          delivered: countIf(isServed),
          rejected: countIf(isStatus('REJECTED')),
          cancelled: countIf(isStatus('CANCELLED')),
          cupsDelivered: { $sum: { $cond: [isServed, '$cups', 0] } },
          // $avg ignores nulls, so requests never accepted/delivered do not count.
          avgSecondsToAccept: { $avg: '$toAccept' },
          avgSecondsToDeliver: { $avg: '$toDeliver' },
        },
      },
    ]),
  ]);
  return {
    employees: { total: totalEmployees, active: activeEmployees },
    requests: {
      total: agg?.total ?? 0,
      pending: agg?.pending ?? 0,
      inProgress: agg?.inProgress ?? 0,
      ready: agg?.ready ?? 0,
      delivered: agg?.delivered ?? 0,
      rejected: agg?.rejected ?? 0,
      cancelled: agg?.cancelled ?? 0,
    },
    cupsDelivered: agg?.cupsDelivered ?? 0,
    avgSecondsToAccept: roundOrNull(agg?.avgSecondsToAccept),
    avgSecondsToDeliver: roundOrNull(agg?.avgSecondsToDeliver),
  };
}

// ------------------------------------------------------------------------------------ time series

const FORMATS: Record<ReportGranularity, string> = { day: '%Y-%m-%d', week: '%G-W%V', month: '%Y-%m' };
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar date (UTC midnight of the local Y-M-D) of an instant, as seen in `tz`. */
function localDate(instant: Date, tz: string): Date {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(instant)
    .split('-')
    .map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

/** ISO-8601 week label, matching MongoDB's `%G-W%V`. */
export function isoWeekKey(date: Date): string {
  const t = new Date(date.getTime());
  const weekday = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${t.getUTCFullYear()}-W${pad(week)}`;
}

/**
 * Every bucket label between `from` and `to` in `tz`, so days with no requests still appear as zero.
 * Refuses ranges with more than MAX_REPORT_BUCKETS[granularity] buckets.
 */
export function bucketKeys(granularity: ReportGranularity, from: Date, to: Date, tz: string): string[] {
  const start = localDate(from, tz);
  const end = localDate(to, tz);
  const max = MAX_REPORT_BUCKETS[granularity];
  const keys: string[] = [];
  const push = (k: string) => {
    if (keys[keys.length - 1] === k) return;
    keys.push(k);
    if (keys.length > max) {
      throw badRequest(`That range is too long for ${granularity}ly figures (at most ${max} ${granularity}s).`, [
        { path: 'from', message: `At most ${max} ${granularity}s` },
      ]);
    }
  };
  if (granularity === 'month') {
    for (let y = start.getUTCFullYear(), m = start.getUTCMonth(); y < end.getUTCFullYear() || (y === end.getUTCFullYear() && m <= end.getUTCMonth()); m === 11 ? (y++, (m = 0)) : m++) {
      push(`${y}-${pad(m + 1)}`);
    }
    return keys;
  }
  for (let t = start.getTime(); t <= end.getTime(); t += granularity === 'week' ? 7 * DAY_MS : DAY_MS) {
    const d = new Date(t);
    push(granularity === 'week' ? isoWeekKey(d) : `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`);
  }
  // A partial last week can be skipped by 7-day steps; make sure the end's week is there.
  if (granularity === 'week') push(isoWeekKey(end));
  return keys;
}

export async function reportTimeseries(q: {
  granularity: ReportGranularity;
  from: string;
  to: string;
  tz: string;
  departmentId?: string | undefined;
}): Promise<TimeseriesPoint[]> {
  const keys = bucketKeys(q.granularity, new Date(q.from), new Date(q.to), q.tz);
  const rows = await TeaRequest.aggregate<TimeseriesPoint & { _id: string }>([
    { $match: requestMatch(q) },
    {
      $group: {
        _id: { $dateToString: { date: '$createdAt', format: FORMATS[q.granularity], timezone: q.tz } },
        total: { $sum: 1 },
        delivered: countIf(isServed),
        rejected: countIf(isStatus('REJECTED')),
        cancelled: countIf(isStatus('CANCELLED')),
      },
    },
  ]);
  const byKey = new Map(rows.map((r) => [r._id, r]));
  return keys.map((period) => {
    const r = byKey.get(period);
    return { period, total: r?.total ?? 0, delivered: r?.delivered ?? 0, rejected: r?.rejected ?? 0, cancelled: r?.cancelled ?? 0 };
  });
}

// ------------------------------------------------------------------------------- tea consumption

export async function reportItems(q: Range): Promise<ItemReportRow[]> {
  const rows = await TeaRequest.aggregate<ItemReportRow & { _id: Types.ObjectId }>([
    { $match: { ...requestMatch(q), status: { $nin: ['CANCELLED', 'REJECTED'] } } },
    { $sort: { createdAt: -1 } },
    { $unwind: '$items' },
    {
      $group: {
        _id: '$items.teaItemId',
        name: { $first: '$items.name' },
        requests: { $sum: 1 },
        cupsOrdered: { $sum: '$items.quantity' },
        cupsDelivered: { $sum: { $cond: [isServed, '$items.quantity', 0] } },
      },
    },
    // Current name if the item still exists (it may have been renamed since).
    { $lookup: { from: 'teaItems', localField: '_id', foreignField: '_id', as: 'item', pipeline: [{ $project: { name: 1 } }] } },
    { $sort: { cupsOrdered: -1, _id: 1 } },
  ] as PipelineStage[]);
  return rows.map((r) => {
    const current = (r as unknown as { item: { name: string }[] }).item[0];
    return {
      teaItemId: String(r._id),
      name: current?.name ?? r.name,
      requests: r.requests,
      cupsOrdered: r.cupsOrdered,
      cupsDelivered: r.cupsDelivered,
    };
  });
}

// --------------------------------------------------------------------------- employees & departments

export async function reportEmployees(
  q: Range & { limit: number },
): Promise<{ employees: EmployeeReportRow[]; departments: DepartmentReportRow[] }> {
  const [result] = await TeaRequest.aggregate<{
    employees: (Omit<EmployeeReportRow, 'userId'> & { _id: Types.ObjectId })[];
    departments: (Omit<DepartmentReportRow, 'departmentId'> & { _id: Types.ObjectId })[];
  }>([
    { $match: requestMatch(q) },
    { $sort: { createdAt: -1 } },
    { $addFields: { cups } },
    {
      $facet: {
        employees: [
          {
            $group: {
              _id: '$requestedBy',
              // Latest snapshot: the name and department at their most recent request.
              fullName: { $first: '$requester.fullName' },
              employeeId: { $first: '$requester.employeeId' },
              departmentName: { $first: '$requester.departmentName' },
              requests: { $sum: 1 },
              delivered: countIf(isServed),
              rejected: countIf(isStatus('REJECTED')),
              cancelled: countIf(isStatus('CANCELLED')),
              cupsDelivered: { $sum: { $cond: [isServed, '$cups', 0] } },
            },
          },
          { $sort: { requests: -1, fullName: 1, _id: 1 } },
          { $limit: q.limit },
        ],
        departments: [
          {
            $group: {
              _id: '$requester.departmentId',
              name: { $first: '$requester.departmentName' },
              requests: { $sum: 1 },
              delivered: countIf(isServed),
              cupsDelivered: { $sum: { $cond: [isServed, '$cups', 0] } },
            },
          },
          { $sort: { requests: -1, name: 1, _id: 1 } },
        ],
      },
    },
  ]);
  return {
    employees: (result?.employees ?? []).map(({ _id, ...r }) => ({ userId: String(_id), ...r })),
    departments: (result?.departments ?? []).map(({ _id, ...r }) => ({ departmentId: String(_id), ...r })),
  };
}

// -------------------------------------------------------------------------------------- tea makers

export async function reportTeaMakers(q: Range): Promise<TeaMakerReportRow[]> {
  const [result] = await TeaRequest.aggregate<{
    actions: { _id: { by: Types.ObjectId; to: string }; n: number }[];
    speed: { _id: Types.ObjectId; avg: number }[];
  }>([
    { $match: requestMatch(q) },
    {
      $facet: {
        // Who took each queue step. Creation and employee cancellations are not tea-maker work.
        actions: [
          { $unwind: '$statusHistory' },
          { $match: { 'statusHistory.to': { $in: ['ACCEPTED', 'REJECTED', 'DELIVERED'] } } },
          { $group: { _id: { by: '$statusHistory.by', to: '$statusHistory.to' }, n: { $sum: 1 } } },
        ],
        // Preparation speed, credited to whoever accepted the request.
        speed: [
          {
            $project: {
              accepter: {
                $first: {
                  $map: { input: { $filter: { input: '$statusHistory', cond: { $eq: ['$$this.to', 'ACCEPTED'] } } }, in: '$$this.by' },
                },
              },
              secondsToReady: seconds(reachedAt('READY'), reachedAt('ACCEPTED')),
            },
          },
          { $match: { accepter: { $ne: null }, secondsToReady: { $ne: null } } },
          { $group: { _id: '$accepter', avg: { $avg: '$secondsToReady' } } },
        ],
      },
    },
  ]);
  const rows = new Map<string, TeaMakerReportRow>();
  const row = (id: Types.ObjectId) => {
    const key = String(id);
    let r = rows.get(key);
    if (!r) {
      r = { userId: key, fullName: '', accepted: 0, rejected: 0, delivered: 0, avgSecondsToReady: null };
      rows.set(key, r);
    }
    return r;
  };
  for (const a of result?.actions ?? []) {
    const r = row(a._id.by);
    if (a._id.to === 'ACCEPTED') r.accepted = a.n;
    else if (a._id.to === 'REJECTED') r.rejected = a.n;
    else r.delivered = a.n;
  }
  for (const s of result?.speed ?? []) row(s._id).avgSecondsToReady = roundOrNull(s.avg);

  const users = await User.find({ _id: { $in: [...rows.keys()] } }).select('fullName').lean<{ _id: Types.ObjectId; fullName: string }[]>();
  for (const u of users) rows.get(String(u._id))!.fullName = u.fullName;
  return [...rows.values()]
    .map((r) => ({ ...r, fullName: r.fullName || 'Former user' }))
    .sort((a, b) => b.accepted + b.rejected - (a.accepted + a.rejected) || a.fullName.localeCompare(b.fullName));
}

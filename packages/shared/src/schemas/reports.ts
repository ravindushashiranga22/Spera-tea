import { z } from 'zod';
import { objectIdSchema } from './common.js';

/** IANA time zone used to group by day/week/month (e.g. "Asia/Colombo"). Defaults to UTC. */
export const timeZoneSchema = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone')
  .default('UTC');

const range = {
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
};
const rangeOrder = <T extends { from?: string | undefined; to?: string | undefined }>(v: T) =>
  !(v.from && v.to) || new Date(v.from) <= new Date(v.to);
const rangeMessage = { path: ['to'], message: '`to` must not be before `from`' };

/** Requests are counted by the time they were placed (`createdAt`), in [from, to]. */
export const reportRangeQuerySchema = z.strictObject({ ...range, departmentId: objectIdSchema.optional() }).refine(rangeOrder, rangeMessage);
export type ReportRangeQuery = z.infer<typeof reportRangeQuerySchema>;

export const REPORT_GRANULARITIES = ['day', 'week', 'month'] as const;
export type ReportGranularity = (typeof REPORT_GRANULARITIES)[number];

/** Most buckets one time series may return (about a year of days, five years of weeks, ten of months). */
export const MAX_REPORT_BUCKETS = { day: 400, week: 270, month: 130 } as const;

export const timeseriesQuerySchema = z
  .strictObject({
    granularity: z.enum(REPORT_GRANULARITIES),
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    tz: timeZoneSchema,
    departmentId: objectIdSchema.optional(),
  })
  .refine(rangeOrder, rangeMessage);
export type TimeseriesQuery = z.infer<typeof timeseriesQuerySchema>;

export const employeeReportQuerySchema = z
  .strictObject({ ...range, departmentId: objectIdSchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(20) })
  .refine(rangeOrder, rangeMessage);

export interface StatusCounts {
  total: number;
  pending: number;
  inProgress: number;
  ready: number;
  delivered: number;
  rejected: number;
  cancelled: number;
}

export interface ReportSummary {
  employees: { total: number; active: number };
  requests: StatusCounts;
  /** Cups delivered (sum of quantities of delivered requests). */
  cupsDelivered: number;
  /** Average seconds from placing a request to it being accepted; null if none. */
  avgSecondsToAccept: number | null;
  /** Average seconds from placing a request to delivery; null if none. */
  avgSecondsToDeliver: number | null;
}

export interface TimeseriesPoint {
  /** Bucket label in the requested time zone: YYYY-MM-DD, YYYY-Www (ISO week) or YYYY-MM. */
  period: string;
  total: number;
  delivered: number;
  rejected: number;
  cancelled: number;
}

export interface ItemReportRow {
  teaItemId: string;
  name: string;
  /** Requests that included the item (cancelled and rejected excluded). */
  requests: number;
  cupsOrdered: number;
  cupsDelivered: number;
}

export interface EmployeeReportRow {
  userId: string;
  fullName: string;
  employeeId: string;
  departmentName: string;
  requests: number;
  delivered: number;
  rejected: number;
  cancelled: number;
  cupsDelivered: number;
}

export interface DepartmentReportRow {
  departmentId: string;
  name: string;
  requests: number;
  delivered: number;
  cupsDelivered: number;
}

export interface TeaMakerReportRow {
  userId: string;
  fullName: string;
  accepted: number;
  rejected: number;
  delivered: number;
  /** Average seconds from acceptance to "ready" for requests this person accepted; null if none. */
  avgSecondsToReady: number | null;
}

import {
  auditLogListQuerySchema,
  employeeReportQuerySchema,
  reportRangeQuerySchema,
  timeseriesQuerySchema,
  updateSettingsSchema,
} from '@spera-tea/shared';
import { sessionRoute, type RouteDef } from '../http/route.js';
import { listAuditActions, listAuditLogs } from '../services/auditLogs.js';
import { reportEmployees, reportItems, reportSummary, reportTeaMakers, reportTimeseries } from '../services/reports.js';
import { getSettings, updateSettings } from '../services/settings.js';

export function reportRoutes(): RouteDef[] {
  return [
    sessionRoute({
      method: 'get', path: '/reports/summary', tag: 'Reports', summary: 'Totals: employees, requests by status, cups, average times.',
      permissions: ['VIEW_REPORTS'], query: reportRangeQuerySchema,
      async handler({ query }) { return { body: await reportSummary(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/reports/timeseries', tag: 'Reports', summary: 'Requests per day, ISO week or month in a time zone; empty periods included.',
      permissions: ['VIEW_REPORTS'], query: timeseriesQuerySchema,
      async handler({ query }) { return { body: await reportTimeseries(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/reports/items', tag: 'Reports', summary: 'Tea consumption per menu item.',
      permissions: ['VIEW_REPORTS'], query: reportRangeQuerySchema,
      async handler({ query }) { return { body: await reportItems(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/reports/employees', tag: 'Reports', summary: 'Most active employees, and totals per department.',
      permissions: ['VIEW_REPORTS'], query: employeeReportQuerySchema,
      async handler({ query }) { return { body: await reportEmployees(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/reports/tea-makers', tag: 'Reports', summary: 'Requests accepted, rejected and delivered per tea maker, and preparation time.',
      permissions: ['VIEW_REPORTS'], query: reportRangeQuerySchema,
      async handler({ query }) { return { body: await reportTeaMakers(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/settings', tag: 'Settings', summary: 'System settings (no secrets). Any signed-in user.',
      async handler() { return { body: await getSettings() }; },
    }),
    sessionRoute({
      method: 'put', path: '/settings', tag: 'Settings', summary: 'Change system settings. Audited.',
      permissions: ['MANAGE_SYSTEM_SETTINGS'], body: updateSettingsSchema,
      async handler({ req, auth, body }) { return { body: await updateSettings(auth, body, req) }; },
    }),
    sessionRoute({
      method: 'get', path: '/audit-logs', tag: 'Audit', summary: 'Administrative actions, newest first.',
      permissions: ['VIEW_AUDIT_LOGS'], query: auditLogListQuerySchema,
      async handler({ query }) { return { body: await listAuditLogs(query) }; },
    }),
    sessionRoute({
      method: 'get', path: '/audit-logs/actions', tag: 'Audit', summary: 'Action names that appear in the audit log.',
      permissions: ['VIEW_AUDIT_LOGS'],
      async handler() { return { body: await listAuditActions() }; },
    }),
  ];
}

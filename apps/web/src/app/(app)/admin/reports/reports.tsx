"use client"

import type {
  DepartmentReportRow,
  EmployeeReportRow,
  ItemReportRow,
  ReportGranularity,
  ReportSummary,
  TeaMakerReportRow,
  TimeseriesPoint,
} from "@spera-tea/shared"
import { Download } from "lucide-react"
import { useMemo, useState } from "react"
import { RequestsBarChart, ShareBar, StatTile } from "@/components/admin/report-charts"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi } from "@/hooks/use-api"
import { qs } from "@/lib/api"
import {
  browserTimeZone,
  downloadCsv,
  formatDuration,
  startOfLocalMonth,
  startOfLocalWeek,
} from "@/lib/report-format"
import type { Department } from "@/lib/types"
import { dayRange, localDay } from "../../tea-shop/history/tea-shop-history"
import { useI18n, useT } from "@/i18n/provider"

type Preset = "today" | "week" | "month" | "30d" | "year" | "custom"
const PRESETS: Preset[] = ["today", "week", "month", "30d", "year", "custom"]
const ALL = "all"
const AUTO = "auto"
const DAY_MS = 86_400_000

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** First and last local day (YYYY-MM-DD) of a preset. */
function presetDays(p: Preset): [string, string] {
  const now = new Date()
  const today = ymd(now)
  switch (p) {
    case "today":
      return [today, today]
    case "week":
      return [ymd(startOfLocalWeek(now)), today]
    case "month":
      return [ymd(startOfLocalMonth(now)), today]
    case "30d":
      return [localDay(29), today]
    case "year":
      return [ymd(new Date(now.getFullYear(), now.getMonth() - 11, 1)), today]
    default:
      return [localDay(6), today]
  }
}

/** Days for short ranges, weeks up to about six months, months beyond. */
function autoGranularity(from: string, to: string): ReportGranularity {
  const days = (new Date(to).getTime() - new Date(from).getTime()) / DAY_MS
  return days <= 62 ? "day" : days <= 190 ? "week" : "month"
}

export function Reports() {
  return (
    <PermissionGate anyOf={["VIEW_REPORTS"]}>
      <ReportsView />
    </PermissionGate>
  )
}

function ReportsView() {
  const { t, localized } = useI18n()
  const [preset, setPreset] = useState<Preset>("month")
  const [custom, setCustom] = useState<[string, string]>(() => presetDays("custom"))
  const [departmentId, setDepartmentId] = useState(ALL)
  const [granularity, setGranularity] = useState<ReportGranularity | typeof AUTO>(AUTO)
  const departments = useApi<Department[]>("/departments?includeInactive=true")

  const [firstDay, lastDay] = preset === "custom" ? custom : presetDays(preset)
  const validRange = !!firstDay && !!lastDay && firstDay <= lastDay
  const range = validRange ? dayRange(firstDay, lastDay) : null
  const dept = departmentId === ALL ? undefined : departmentId
  const tz = useMemo(() => browserTimeZone(), [])
  const step = range ? (granularity === AUTO ? autoGranularity(range.from, range.to) : granularity) : "day"
  const query = range ? { ...range, departmentId: dept } : null

  const summary = useApi<ReportSummary>(query && `/reports/summary${qs(query)}`)
  const series = useApi<TimeseriesPoint[]>(query && `/reports/timeseries${qs({ ...query, granularity: step, tz })}`)
  const items = useApi<ItemReportRow[]>(query && `/reports/items${qs(query)}`)
  const people = useApi<{ employees: EmployeeReportRow[]; departments: DepartmentReportRow[] }>(query && `/reports/employees${qs({ ...query, limit: 20 })}`)
  const makers = useApi<TeaMakerReportRow[]>(query && `/reports/tea-makers${qs(query)}`)
  const s = summary.data
  const period = `${firstDay}_to_${lastDay}`

  return (
    <>
      <PageHeader title={t.reports.title} description={t.reports.text} />

      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap" role="group" aria-label={t.reports.filters}>
        <div className="flex flex-col gap-1">
          <Label id="period-label">{t.reports.period}</Label>
          <Select value={preset} onValueChange={(v) => setPreset(v as Preset)}>
            <SelectTrigger aria-labelledby="period-label" className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((p) => (
                <SelectItem key={p} value={p}>
                  {t.reports.presets[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {preset === "custom" && (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="report-from">{t.reports.from}</Label>
              <Input id="report-from" type="date" value={custom[0]} max={custom[1]} onChange={(e) => setCustom([e.target.value, custom[1]])} className="w-full sm:w-40" />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="report-to">{t.reports.to}</Label>
              <Input id="report-to" type="date" value={custom[1]} min={custom[0]} max={localDay()} onChange={(e) => setCustom([custom[0], e.target.value])} className="w-full sm:w-40" />
            </div>
          </>
        )}
        <div className="flex flex-col gap-1">
          <Label id="step-label">{t.reports.groupBy}</Label>
          <Select value={granularity} onValueChange={(v) => setGranularity(v as ReportGranularity | typeof AUTO)}>
            <SelectTrigger aria-labelledby="step-label" className="w-full sm:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={AUTO}>{t.reports.automatic}</SelectItem>
              <SelectItem value="day">{t.reports.day}</SelectItem>
              <SelectItem value="week">{t.reports.week}</SelectItem>
              <SelectItem value="month">{t.reports.month}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 flex flex-col gap-1">
          <Label id="dept-label">{t.reports.department}</Label>
          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger aria-labelledby="dept-label" className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t.reports.allDepartments}</SelectItem>
              {(departments.data ?? []).map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {localized(d.name, d.nameI18n)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {!validRange && <p className="text-sm text-destructive">{t.reports.badRange}</p>}

      {summary.error && <ErrorState message={summary.error.message} onRetry={summary.reload} />}
      <section aria-label={t.reports.totals} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label={t.reports.requests} value={s?.requests.total} />
        <StatTile label={t.reports.delivered} value={s?.requests.delivered} />
        <StatTile label={t.reports.cupsDelivered} value={s?.cupsDelivered} />
        <StatTile label={t.reports.rejected} value={s?.requests.rejected} hint={s && t.reports.cancelledCount(s.requests.cancelled)} />
        <StatTile label={t.reports.avgAccept} value={s ? formatDuration(s.avgSecondsToAccept, t) : undefined} />
        <StatTile label={t.reports.avgDeliver} value={s ? formatDuration(s.avgSecondsToDeliver, t) : undefined} />
      </section>

      <div className="rounded-xl border p-4">
        {series.error ? (
          <ErrorState message={series.error.message} onRetry={series.reload} />
        ) : (
          <RequestsBarChart title={t.reports.perStep[step] ?? ""} data={series.data} height={200} />
        )}
      </div>

      {/* Two per row only where a half is wide enough for five columns (sidebar included); the 7-column table takes a full row. */}
      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
        <ReportTable
          title={t.reports.consumption}
          description={t.reports.consumptionText}
          loading={!items.data}
          error={items.error?.message}
          empty={t.reports.noTea}
          head={[t.reports.item, t.reports.requests, t.reports.cupsOrdered, t.reports.cupsDelivered, ""]}
          rows={(items.data ?? []).map((r) => [r.name, r.requests, r.cupsOrdered, r.cupsDelivered, <ShareBar key="bar" value={r.cupsOrdered} max={items.data![0]?.cupsOrdered ?? 0} />])}
          onCsv={() => downloadCsv(`tea-consumption_${period}.csv`, [t.reports.item, t.reports.requests, t.reports.cupsOrdered, t.reports.cupsDelivered], (items.data ?? []).map((r) => [r.name, r.requests, r.cupsOrdered, r.cupsDelivered]))}
        />
        <ReportTable
          title={t.reports.departments}
          loading={!people.data}
          error={people.error?.message}
          empty={t.reports.noRequests}
          head={[t.reports.department, t.reports.requests, t.reports.delivered, t.reports.cupsDelivered, ""]}
          rows={(people.data?.departments ?? []).map((r) => [r.name, r.requests, r.delivered, r.cupsDelivered, <ShareBar key="bar" value={r.requests} max={people.data!.departments[0]?.requests ?? 0} />])}
          onCsv={() => downloadCsv(`departments_${period}.csv`, [t.reports.department, t.reports.requests, t.reports.delivered, t.reports.cupsDelivered], (people.data?.departments ?? []).map((r) => [r.name, r.requests, r.delivered, r.cupsDelivered]))}
        />
        <ReportTable
          title={t.reports.employees}
          description={t.reports.topEmployees}
          className="2xl:order-last 2xl:col-span-2"
          loading={!people.data}
          error={people.error?.message}
          empty={t.reports.noRequests}
          head={[t.reports.employee, t.reports.department, t.reports.requests, t.reports.delivered, t.reports.rejected, t.reports.cancelled, t.reports.cups]}
          rows={(people.data?.employees ?? []).map((r) => [`${r.fullName} (${r.employeeId})`, r.departmentName, r.requests, r.delivered, r.rejected, r.cancelled, r.cupsDelivered])}
          onCsv={() =>
            downloadCsv(`employees_${period}.csv`, [t.reports.employee, t.reports.employeeId, t.reports.department, t.reports.requests, t.reports.delivered, t.reports.rejected, t.reports.cancelled, t.reports.cupsDelivered], (people.data?.employees ?? []).map((r) => [r.fullName, r.employeeId, r.departmentName, r.requests, r.delivered, r.rejected, r.cancelled, r.cupsDelivered]))
          }
        />
        <ReportTable
          title={t.reports.teaMakers}
          description={t.reports.teaMakersText}
          loading={!makers.data}
          error={makers.error?.message}
          empty={t.reports.noHandled}
          head={[t.reports.teaMaker, t.reports.accepted, t.reports.rejected, t.reports.delivered, t.reports.avgPrep]}
          rightAlign={[4]}
          rows={(makers.data ?? []).map((r) => [r.fullName, r.accepted, r.rejected, r.delivered, formatDuration(r.avgSecondsToReady, t)])}
          onCsv={() => downloadCsv(`tea-makers_${period}.csv`, [t.reports.teaMaker, t.reports.accepted, t.reports.rejected, t.reports.delivered, t.reports.avgPrepSeconds], (makers.data ?? []).map((r) => [r.fullName, r.accepted, r.rejected, r.delivered, r.avgSecondsToReady ?? ""]))}
        />
      </div>
    </>
  )
}

function ReportTable({
  title,
  description,
  head,
  rows,
  loading,
  error,
  empty,
  onCsv,
  rightAlign = [],
  className,
}: {
  title: string
  description?: string
  head: string[]
  rows: React.ReactNode[][]
  loading: boolean
  error?: string
  empty: string
  onCsv: () => void
  /** Columns that are right-aligned even though they hold text (durations). */
  rightAlign?: number[]
  className?: string
}) {
  const t = useT()
  // Numbers (and durations) are right-aligned so they line up; text stays left.
  const numeric = head.map((_, j) => rightAlign.includes(j) || (rows.length > 0 && rows.every((r) => typeof r[j] === "number")))
  return (
    <section className={cn("flex min-w-0 flex-col gap-2 rounded-xl border p-4", className)} aria-label={title}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        <Button variant="ghost" size="sm" onClick={onCsv} disabled={loading || rows.length === 0}>
          <Download /> CSV
        </Button>
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : loading ? (
        <Skeleton className="h-24 w-full" />
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table data-stack>
            <TableHeader>
              <TableRow>
                {head.map((h, i) => (
                  // Headings may wrap (long Sinhala / Tamil labels); a single long word still sets the column width.
                  <TableHead key={i} className={cn("whitespace-normal", numeric[i] && "text-right")}>
                    {h || <span className="sr-only">{t.reports.share}</span>}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  {r.map((cell, j) => (
                    <TableCell key={j} data-label={j > 0 ? head[j] || undefined : undefined} className={numeric[j] ? "text-right tabular-nums" : j === 0 ? "font-medium sm:min-w-28 sm:whitespace-normal" : typeof cell === "object" ? "w-24" : undefined}>
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}

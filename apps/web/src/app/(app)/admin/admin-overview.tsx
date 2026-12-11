"use client"

import type { ReportSummary, TimeseriesPoint } from "@spera-tea/shared"
import { CheckCircle2, ClipboardList, Clock, Users, XCircle } from "lucide-react"
import Link from "next/link"
import { useMemo } from "react"
import { PendingSignupsBanner, usePendingSignups } from "@/components/admin/pending-signups"
import { RequestsBarChart, StatTile } from "@/components/admin/report-charts"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { qs } from "@/lib/api"
import { useLiveRefresh } from "@/lib/realtime"
import { browserTimeZone, formatDuration, startOfLocalDay, startOfLocalMonth } from "@/lib/report-format"
import { useT } from "@/i18n/provider"

export function AdminOverview() {
  return (
    <PermissionGate anyOf={["VIEW_REPORTS"]}>
      <Overview />
    </PermissionGate>
  )
}

function Overview() {
  // Fixed once per visit so the queries (and their URLs) stay stable.
  const ranges = useMemo(() => {
    const now = new Date()
    const today = startOfLocalDay(now)
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 0, 0, 0, -1).toISOString()
    return {
      tz: browserTimeZone(),
      today: today.toISOString(),
      end,
      daily: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13).toISOString(),
      monthly: new Date(startOfLocalMonth(now).getFullYear(), startOfLocalMonth(now).getMonth() - 11, 1).toISOString(),
    }
  }, [])
  const allTime = useApi<ReportSummary>("/reports/summary")
  const today = useApi<ReportSummary>(`/reports/summary${qs({ from: ranges.today, to: ranges.end })}`)
  const daily = useApi<TimeseriesPoint[]>(`/reports/timeseries${qs({ granularity: "day", from: ranges.daily, to: ranges.end, tz: ranges.tz })}`)
  const monthly = useApi<TimeseriesPoint[]>(`/reports/timeseries${qs({ granularity: "month", from: ranges.monthly, to: ranges.end, tz: ranges.tz })}`)
  useLiveRefresh(() => {
    allTime.reload()
    today.reload()
    daily.reload()
    monthly.reload()
  })

  const tr = useT()
  const s = allTime.data
  const td = today.data
  const open = s ? s.requests.pending + s.requests.inProgress + s.requests.ready : undefined
  const error = allTime.error ?? daily.error ?? monthly.error
  const pendingSignups = usePendingSignups()

  return (
    <>
      <PageHeader
        title={tr.overview.title}
        description={tr.overview.text}
        actions={
          <Button variant="outline" asChild>
            <Link href="/admin/reports">{tr.overview.detailedReports}</Link>
          </Button>
        }
      />
      <PendingSignupsBanner count={pendingSignups.count} />
      {error && <ErrorState message={error.message} onRetry={() => (allTime.reload(), daily.reload(), monthly.reload())} />}

      <section aria-label={tr.overview.allTime} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile icon={Users} label={tr.overview.employees} value={s?.employees.total} hint={s && tr.overview.activeCount(s.employees.active)} />
        <StatTile icon={ClipboardList} label={tr.overview.teaRequests} value={s?.requests.total} hint={td && tr.overview.todayCount(td.requests.total)} />
        <StatTile icon={Clock} label={tr.overview.openNow} value={open} hint={s && tr.overview.waitingReady(s.requests.pending, s.requests.ready)} />
        <StatTile icon={CheckCircle2} label={tr.overview.completed} value={s?.requests.delivered} hint={s && tr.overview.cupsDelivered(s.cupsDelivered)} />
        <StatTile icon={XCircle} label={tr.overview.rejected} value={s?.requests.rejected} hint={s && tr.overview.cancelledByEmployees(s.requests.cancelled)} />
      </section>

      <section aria-label={tr.overview.serviceTimes} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatTile label={tr.overview.avgAccept} value={td ? formatDuration(td.avgSecondsToAccept, tr) : undefined} />
        <StatTile label={tr.overview.avgDeliver} value={td ? formatDuration(td.avgSecondsToDeliver, tr) : undefined} />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border p-4">
          <RequestsBarChart title={tr.overview.perDay} data={daily.data} />
        </div>
        <div className="rounded-xl border p-4">
          <RequestsBarChart title={tr.overview.perMonth} data={monthly.data} />
        </div>
      </div>
    </>
  )
}

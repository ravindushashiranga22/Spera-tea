"use client"

import type { TimeseriesPoint } from "@spera-tea/shared"
import type { LucideIcon } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { periodLabel } from "@/lib/report-format"
import { cn } from "@/lib/utils"
import { useI18n } from "@/i18n/provider"

/** A headline number. Used instead of a chart when one value is the whole story. */
export function StatTile({ label, value, hint, icon: Icon }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-3 sm:p-4">
      <div className="flex items-start gap-2 text-sm [overflow-wrap:anywhere] text-muted-foreground">
        {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}
        {label}
      </div>
      <div className="text-2xl font-semibold tabular-nums">{value ?? <Skeleton className="h-8 w-16" />}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  )
}

/**
 * Requests per period: one series, so one hue and no legend. Bars are thin with a 2px gap, rounded at the
 * data end, anchored to a baseline. Each bar shows its numbers on hover/focus; a hidden table carries the
 * same data for screen readers.
 */
export function RequestsBarChart({ title, data, height = 160 }: { title: string; data?: TimeseriesPoint[]; height?: number }) {
  const { t, locale } = useI18n()
  if (!data) return <Skeleton className="w-full" style={{ height: height + 40 }} />
  const max = Math.max(1, ...data.map((d) => d.total))
  const total = data.reduce((n, d) => n + d.total, 0)
  // Label at most five periods on the axis, in short form, so labels never collide.
  const every = Math.max(1, Math.ceil(data.length / 5))
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{t.reports.inTotal(total)}</span>
      </figcaption>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between text-right text-[11px] text-muted-foreground tabular-nums" style={{ height }} aria-hidden>
          <span>{max}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-end gap-0.5 border-b border-border" style={{ height }} aria-hidden>
            {data.map((d, i) => (
              <div key={d.period} tabIndex={0} className="group relative flex h-full min-w-0 flex-1 items-end outline-none">
                {/* Hit target is the whole column, wider and taller than the bar. */}
                <div
                  className={cn("w-full rounded-t-[4px] bg-primary/80 transition-colors group-hover:bg-primary group-focus-visible:bg-primary", d.total === 0 && "bg-transparent")}
                  style={{ height: `${(d.total / max) * 100}%` }}
                />
                {/* Inside the plot, anchored away from the nearest edge so it is never clipped. */}
                <div className={cn("pointer-events-none absolute top-1 z-10 hidden rounded-md", i < data.length / 3 ? "left-0" : i >= (data.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2", " border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-md group-hover:block group-focus-visible:block")}>
                  <div className="font-medium">{periodLabel(d.period, false, locale)}</div>
                  <div className="tabular-nums">{t.reports.requestsCount(d.total)}</div>
                  <div className="text-muted-foreground tabular-nums">{t.reports.barDetail(d.delivered, d.rejected, d.cancelled)}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-0.5 text-[11px] text-muted-foreground" aria-hidden>
            {data.map((d, i) => (
              <span key={d.period} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
                {i % every === 0 ? periodLabel(d.period, true, locale) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="sr-only">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>{t.reports.period}</th>
            <th>{t.reports.requests}</th>
            <th>{t.reports.delivered}</th>
            <th>{t.reports.rejected}</th>
            <th>{t.reports.cancelled}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.period}>
              <td>{periodLabel(d.period, false, locale)}</td>
              <td>{d.total}</td>
              <td>{d.delivered}</td>
              <td>{d.rejected}</td>
              <td>{d.cancelled}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  )
}

/** Inline magnitude bar for a table cell (share of the largest row). */
export function ShareBar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-1.5 w-full min-w-16 rounded-full bg-muted" aria-hidden>
      <div className="h-full rounded-full bg-primary/70" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  )
}

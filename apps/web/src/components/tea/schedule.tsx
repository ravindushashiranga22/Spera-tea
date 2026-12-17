"use client"

import {
  DEFAULT_SETTINGS,
  SCHEDULE_PRESETS,
  SCHEDULE_RULES,
  formatOfficeTime,
  localParts,
  officeDateTime,
  scheduleProblem,
  scheduleState,
  type OfficeHours,
  type ScheduleProblem,
} from "@spera-tea/shared"
import { Clock, Zap } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api"
import type { SystemSettings } from "@/lib/settings"
import type { TeaRequest } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { Dictionary } from "@/i18n/dictionaries"
import { useT } from "@/i18n/provider"

/** Delivery times ("for 09:00"): picker, badges and the office clock. See docs/scheduled-orders.md. */

const DEFAULT_OFFICE: OfficeHours = {
  timeZone: DEFAULT_SETTINGS.officeTimeZone,
  startHour: DEFAULT_SETTINGS.officeStartHour,
  endHour: DEFAULT_SETTINGS.officeEndHour,
}
let officeCache: OfficeHours | null = null
let officeLoading: Promise<OfficeHours> | null = null

/** Office time zone and hours from settings, fetched once per page load (defaults until then). */
export function useOfficeHours(): OfficeHours {
  const [office, setOffice] = useState<OfficeHours>(officeCache ?? DEFAULT_OFFICE)
  useEffect(() => {
    if (officeCache) return
    // Promise.resolve: a failed or odd answer falls back to the defaults instead of breaking the page.
    officeLoading ??= Promise.resolve()
      .then(() => api<SystemSettings>("/settings"))
      .then((s) => {
        const ok = typeof s?.officeTimeZone === "string" && Number.isInteger(s.officeStartHour) && Number.isInteger(s.officeEndHour)
        officeCache = ok ? { timeZone: s.officeTimeZone, startHour: s.officeStartHour, endHour: s.officeEndHour } : DEFAULT_OFFICE
        return officeCache
      })
      .catch(() => {
        officeLoading = null
        return DEFAULT_OFFICE
      })
    let live = true
    void officeLoading.then((o) => live && setOffice(o))
    return () => {
      live = false
    }
  }, [])
  return office
}

/** The current time, refreshed every `everyMs` so "due soon" badges change by themselves. */
export function useNow(everyMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`

export function scheduleProblemText(t: Dictionary, problem: ScheduleProblem, office: OfficeHours): string {
  if (problem === "NOT_TODAY") return t.tea.scheduleNotToday
  if (problem === "TOO_SOON") return t.tea.scheduleTooSoon(SCHEDULE_RULES.minLeadMinutes)
  return t.tea.scheduleOutsideHours(hourText(office.startHour), hourText(office.endHour))
}

/** "HH:MM" today (office time) → the instant, or null for an empty / malformed value. */
export function officeTimeToday(hhmm: string, office: OfficeHours, now: Date): Date | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm)
  if (!m) return null
  return officeDateTime(localParts(now, office.timeZone).day, Number(m[1]) * 60 + Number(m[2]), office.timeZone)
}

const TONE = {
  ASAP: "border-transparent bg-muted text-muted-foreground",
  UPCOMING: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-400/40 dark:bg-sky-400/10 dark:text-sky-400",
  DUE_SOON: "border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-400",
  DUE_NOW: "border-orange-400 bg-orange-100 text-orange-950 dark:border-orange-400/60 dark:bg-orange-500/20 dark:text-orange-300",
  LATE: "border-red-300 bg-red-50 text-red-900 dark:border-red-500/50 dark:bg-red-500/15 dark:text-red-400",
  DONE: "border-transparent bg-muted text-muted-foreground",
} as const

// Only a waiting order still has a time to meet: Accepted is the end of an order.
const FINISHED = new Set(["ACCEPTED", "PREPARING", "READY", "DELIVERED", "REJECTED", "CANCELLED"])

/**
 * The time badge on a request: "ASAP", or "For 09:00" (employees) / "Due 09:00" (tea shop), turning
 * "Due soon", "Due now" and "Late" as the time comes while the order is still being made.
 */
export function ScheduleBadge({
  request,
  audience = "customer",
  now,
  className,
}: {
  request: Pick<TeaRequest, "scheduledFor" | "status">
  audience?: "customer" | "shop"
  /** Defaults to a clock that ticks every 30 s. */
  now?: Date
  className?: string
}) {
  const t = useT()
  const office = useOfficeHours()
  const tick = useNow()
  if (!request.scheduledFor) {
    return (
      <Badge variant="outline" className={cn("gap-1 font-normal", TONE.ASAP, className)}>
        <Zap aria-hidden />
        {t.tea.asapBadge}
      </Badge>
    )
  }
  const time = formatOfficeTime(request.scheduledFor, office.timeZone)
  const state = FINISHED.has(request.status) ? "DONE" : scheduleState(request.scheduledFor, now ?? tick)
  const label =
    state === "DUE_SOON" ? t.tea.dueSoon(time)
    : state === "DUE_NOW" ? t.tea.dueNow(time)
    : state === "LATE" ? t.tea.late(time)
    : audience === "shop" ? t.tea.dueAt(time)
    : t.tea.forTime(time)
  return (
    <Badge variant="outline" className={cn("gap-1 font-medium tabular-nums", TONE[state], className)} data-schedule={state}>
      <Clock aria-hidden />
      {label}
    </Badge>
  )
}

/**
 * "When": as soon as possible (default) or a time later today. `value` is "" for ASAP, else "HH:MM" in the
 * office's time zone; `problem` is the reason the chosen time can't be used, shown under the field.
 */
export function WhenPicker({
  value,
  onChange,
  problem,
  disabled,
}: {
  value: string | null
  onChange: (v: string | null) => void
  problem: string | null
  disabled?: boolean
}) {
  const t = useT()
  const office = useOfficeHours()
  const now = useNow()
  const timeId = useId()
  const hintId = useId()
  const timed = value !== null
  const presets = SCHEDULE_PRESETS.filter((p) => {
    const when = officeTimeToday(p, office, now)
    return when !== null && scheduleProblem(when, now, office) === null
  })
  const option = (active: boolean) =>
    cn(
      "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm transition-colors sm:min-h-8",
      active ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
    )

  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 text-sm font-medium">{t.tea.when}</legend>
      <div role="radiogroup" aria-label={t.tea.when} className="flex gap-1 rounded-lg border bg-muted/40 p-1 dark:bg-secondary">
        <button type="button" role="radio" aria-checked={!timed} className={option(!timed)} onClick={() => onChange(null)}>
          <Zap className="size-4" aria-hidden />
          {t.tea.asap}
        </button>
        <button type="button" role="radio" aria-checked={timed} className={option(timed)} onClick={() => onChange(value ?? "")}>
          <Clock className="size-4" aria-hidden />
          {t.tea.atTime}
        </button>
      </div>
      {timed && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={timeId} className="sr-only">
              {t.tea.pickTime}
            </label>
            <Input
              id={timeId}
              type="time"
              step={SCHEDULE_RULES.stepMinutes * 60}
              min={hourText(office.startHour)}
              max={hourText(office.endHour)}
              value={value}
              aria-invalid={!!problem}
              aria-describedby={hintId}
              onChange={(e) => onChange(e.target.value)}
              className="w-32 tabular-nums"
            />
            {presets.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t.tea.presetsLabel}>
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => onChange(p)}
                    aria-pressed={value === p}
                    className={cn(
                      "min-h-9 rounded-full border px-3 text-xs tabular-nums transition-colors sm:min-h-7",
                      value === p ? "border-primary bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p id={hintId} className={cn("text-xs", problem ? "text-destructive" : "text-muted-foreground")} aria-live="polite">
            {problem ?? t.tea.scheduleHint(hourText(office.startHour), hourText(office.endHour))}
          </p>
        </div>
      )}
    </fieldset>
  )
}

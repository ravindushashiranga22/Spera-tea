"use client"

import { scheduleState } from "@spera-tea/shared"
import { MessageSquareText } from "lucide-react"
import { useEffect, useState } from "react"
import { api } from "@/lib/api"
import type { TeaRequest } from "@/lib/types"
import { cn } from "@/lib/utils"
import { RequestStatusBadge } from "./request-status"
import { ScheduleBadge } from "./schedule"
import { type Dictionary, dictionaries } from "@/i18n/dictionaries"
import { useI18n } from "@/i18n/provider"
import { formatDate } from "@/i18n/dates"

/** Re-renders every 30 s so "5 min ago" stays current. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export function ago(iso: string, now: number, t: Dictionary = dictionaries.en, locale?: string) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return t.time.justNow
  if (minutes < 60) return t.time.minutesAgo(minutes)
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? t.time.hoursMinutesAgo(hours, minutes % 60) : formatDate(new Date(iso), locale ?? "en-GB")
}

/**
 * The tea shop opened an order (a tap on its card, or the phone notification): the server records it as
 * Seen and accepts it if it is still waiting, so the requester sees "Done" (docs/order-seen.md). Showing the
 * board alone marks nothing. Returns the order, or null if it could not be recorded (the board still works).
 * `open: true` is sent for servers from before Seen and Done went together.
 */
export async function markSeen(id: string): Promise<TeaRequest | null> {
  try {
    return await api<TeaRequest>(`/tea-requests/${id}/seen`, { method: "POST", body: { open: true } })
  } catch {
    return null
  }
}

/**
 * One order on the tea shop board. It has no buttons: tapping anywhere on it opens the order, which for the
 * tea shop finishes it (docs/order-seen.md).
 */
export function QueueCard({ request: r, now, onOpen }: { request: TeaRequest; now: number; onOpen: (r: TeaRequest) => void }) {
  const { t, localized, locale } = useI18n()
  // An ASAP order waiting over 10 minutes is flagged; a timed one is flagged as its time comes instead.
  const waitingLong = !r.scheduledFor && r.status === "PENDING" && now - new Date(r.createdAt).getTime() > 10 * 60_000
  const due = r.scheduledFor && r.status !== "READY" ? scheduleState(r.scheduledFor, new Date(now)) : null

  return (
    <article
      id={`order-${r.id}`}
      aria-labelledby={`req-${r.id}`}
      className={cn(
        // The whole card opens the order (its name is the button; see the stretched area below).
        "relative flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-xs transition-colors hover:bg-muted/40",
        waitingLong && "border-amber-400",
        due === "DUE_SOON" && "border-amber-400 ring-1 ring-amber-400/40",
        due === "DUE_NOW" && "border-orange-500 ring-2 ring-orange-500/40",
        due === "LATE" && "border-red-500 ring-2 ring-red-500/40",
      )}
      data-due={due ?? undefined}
    >
      <header className="flex items-start justify-between gap-2">
        <button
          type="button"
          className="min-h-11 min-w-0 text-left after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring sm:min-h-0"
          onClick={() => onOpen(r)}
        >
          <h3 id={`req-${r.id}`} className="font-semibold underline-offset-4 hover:underline">
            #{r.requestNo} · {r.requester.fullName}
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {r.requester.department.name} · {r.requester.employeeId}
          </p>
        </button>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <RequestStatusBadge status={r.status} />
          <ScheduleBadge request={r} audience="shop" now={new Date(now)} />
        </div>
      </header>

      <ul className="flex flex-col gap-0.5 text-sm">
        {r.items.map((i) => (
          <li key={i.teaItemId} className="flex justify-between gap-2">
            <span>{localized(i.name, i.nameI18n)}</span>
            <span className="font-semibold tabular-nums">× {i.quantity}</span>
          </li>
        ))}
      </ul>

      {r.instructions && (
        <p className="flex gap-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-label={t.shop.instructions} />
          <span className="break-words">{r.instructions}</span>
        </p>
      )}

      <footer className="flex flex-wrap items-center gap-2">
        <span className={cn("text-xs text-muted-foreground", waitingLong && "font-medium text-amber-700 dark:text-amber-300")}>
          {ago(r.createdAt, now, t, locale)}
          {r.assignedTo && ` · ${r.assignedTo.fullName}`}
        </span>
      </footer>
    </article>
  )
}

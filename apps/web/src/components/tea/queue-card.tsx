"use client"

import { LIMITS, countsAsTeaShop, scheduleState } from "@spera-tea/shared"
import { Loader2, MessageSquareText, BellRing, Check, type LucideIcon, PackageCheck, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useAuth } from "@/components/auth/auth-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import type { RequestStatus, TeaRequest } from "@/lib/types"
import { cn } from "@/lib/utils"
import { RequestStatusBadge } from "./request-status"
import { ScheduleBadge } from "./schedule"
import { type Dictionary, dictionaries } from "@/i18n/dictionaries"
import { useI18n, useT } from "@/i18n/provider"
import { activeDictionary, apiErrorMessage } from "@/i18n/translate"
import { formatDate } from "@/i18n/dates"

/** The single next step for each open status, and the permission it needs (mirrors the API's status machine). */
type Step = { to: RequestStatus; label: "accept" | "markReady" | "markDelivered"; icon: LucideIcon; permission: "ACCEPT_TEA_REQUEST" | "UPDATE_REQUEST_STATUS" }
const NEXT: Partial<Record<RequestStatus, Step>> = {
  PENDING: { to: "ACCEPTED", label: "accept", icon: Check, permission: "ACCEPT_TEA_REQUEST" },
  // Two-column board: accepted ("Done" for the employee) goes straight to delivered. Orders already preparing
  // or ready keep their remaining steps.
  ACCEPTED: { to: "DELIVERED", label: "markDelivered", icon: PackageCheck, permission: "UPDATE_REQUEST_STATUS" },
  PREPARING: { to: "READY", label: "markReady", icon: BellRing, permission: "UPDATE_REQUEST_STATUS" },
  READY: { to: "DELIVERED", label: "markDelivered", icon: PackageCheck, permission: "UPDATE_REQUEST_STATUS" },
}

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

/** Orders already reported as seen from this tab, so each is sent once. */
const reportedSeen = new Set<string>()

/**
 * Records that the tea shop has seen an order (docs/order-seen.md). Once per order per tab unless `force`;
 * returns the order, or null if it could not be recorded (the board still works without it).
 * `open`: a tea maker opened the order itself, so the server also accepts it if it is still waiting (the
 * requester sees "Done"). Always sent; the server makes repeats harmless.
 */
export async function markSeen(id: string, force = false, open = false): Promise<TeaRequest | null> {
  if (reportedSeen.has(id) && !force && !open) return null
  reportedSeen.add(id)
  try {
    return await api<TeaRequest>(`/tea-requests/${id}/seen`, { method: "POST", ...(open ? { body: { open: true } } : {}) })
  } catch {
    reportedSeen.delete(id)
    return null
  }
}

/** How long an unseen card must stay on screen before it counts as seen. */
export const SEEN_AFTER_MS = 1_000

/**
 * Marks an open, unseen order as seen once its card has been on screen for a moment while the page is in
 * front. Browsers without IntersectionObserver skip this; opening or acting on the order still counts.
 */
function useSeenOnScreen(ref: React.RefObject<HTMLElement | null>, r: TeaRequest, counts: boolean) {
  const unseen = counts && !r.seenAt && ["PENDING", "ACCEPTED", "PREPARING", "READY"].includes(r.status)
  useEffect(() => {
    const el = ref.current
    if (!unseen || !el || typeof IntersectionObserver === "undefined") return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer)
        if (entry?.isIntersecting && document.visibilityState === "visible") {
          timer = setTimeout(() => void markSeen(r.id), SEEN_AFTER_MS)
        }
      },
      { threshold: 0.6 },
    )
    observer.observe(el)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [ref, r.id, unseen])
}

export async function moveRequest(r: TeaRequest, to: RequestStatus, reason?: string) {
  return api<TeaRequest>(`/tea-requests/${r.id}/status`, {
    method: "PATCH",
    body: { status: to, expectedStatus: r.status, ...(reason ? { reason } : {}) },
  })
}

export function QueueCard({
  request: r,
  now,
  onChanged,
  onReject,
  onOpen,
  onMove,
  moving = false,
}: {
  request: TeaRequest
  now: number
  onChanged: () => void
  onReject: (r: TeaRequest) => void
  onOpen: (r: TeaRequest) => void
  /** The board moves the card at once and sends the change (optimistic); without it the card waits. */
  onMove?: (r: TeaRequest, to: RequestStatus) => void
  /** A move of this card is still being saved. */
  moving?: boolean
}) {
  const { can } = useAuth()
  const { t, localized, locale } = useI18n()
  const [saving, setSaving] = useState(false)
  const busy = saving || moving
  const ref = useRef<HTMLElement>(null)
  // Only the tea shop's own sighting counts; an administrator looking at the board changes nothing.
  useSeenOnScreen(ref, r, countsAsTeaShop({ has: can }))
  const next = NEXT[r.status]
  // An ASAP order waiting over 10 minutes is flagged; a timed one is flagged as its time comes instead.
  const waitingLong = !r.scheduledFor && r.status === "PENDING" && now - new Date(r.createdAt).getTime() > 10 * 60_000
  const due = r.scheduledFor && r.status !== "READY" ? scheduleState(r.scheduledFor, new Date(now)) : null

  const advance = async () => {
    if (!next || busy) return
    if (onMove) {
      onMove(r, next.to)
      return
    }
    setSaving(true)
    try {
      await moveRequest(r, next.to)
      toast.success(t.shop.movedTo(r.requestNo, t.status[next.to]))
    } catch (err) {
      toast.error(apiErrorMessage(activeDictionary(), err))
    } finally {
      setSaving(false)
      onChanged()
    }
  }

  return (
    <article
      ref={ref}
      id={`order-${r.id}`}
      aria-labelledby={`req-${r.id}`}
      aria-busy={busy || undefined}
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-card p-3 shadow-xs",
        waitingLong && "border-amber-400",
        due === "DUE_SOON" && "border-amber-400 ring-1 ring-amber-400/40",
        due === "DUE_NOW" && "border-orange-500 ring-2 ring-orange-500/40",
        due === "LATE" && "border-red-500 ring-2 ring-red-500/40",
      )}
      data-due={due ?? undefined}
    >
      <header className="flex items-start justify-between gap-2">
        <button type="button" className="min-h-11 min-w-0 text-left sm:min-h-0" onClick={() => onOpen(r)}>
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

      <footer className="flex flex-wrap items-center justify-between gap-2">
        <span className={cn("text-xs text-muted-foreground", waitingLong && "font-medium text-amber-700 dark:text-amber-300")}>
          {ago(r.createdAt, now, t, locale)}
          {r.assignedTo && ` · ${r.assignedTo.fullName}`}
        </span>
        {/* Phones: full-width buttons, the main action wider, with a clear gap from Reject. */}
        <div className="flex w-full gap-3 sm:w-auto sm:gap-2">
          {r.status === "PENDING" && can("REJECT_TEA_REQUEST") && (
            <Button variant="destructive" size="sm" className="flex-1 sm:flex-none" disabled={busy} onClick={() => onReject(r)}>
              <X aria-hidden /> {t.shop.reject}
            </Button>
          )}
          {next && can(next.permission) && (
            <Button size="sm" className="flex-[2] sm:flex-none" disabled={busy} onClick={advance}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <next.icon aria-hidden />}
              {t.shop[next.label]}
            </Button>
          )}
        </div>
      </footer>
    </article>
  )
}

export function RejectDialog({ request, onClose, onDone }: { request: TeaRequest | null; onClose: () => void; onDone: () => void }) {
  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{request && <RejectForm key={request.id} request={request} onClose={onClose} onDone={onDone} />}</DialogContent>
    </Dialog>
  )
}

function RejectForm({ request, onClose, onDone }: { request: TeaRequest; onClose: () => void; onDone: () => void }) {
  const t = useT()
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!reason.trim()) {
      setError(t.shop.reasonHint)
      return
    }
    setBusy(true)
    try {
      await moveRequest(request, "REJECTED", reason.trim())
      toast.success(t.shop.rejected(request.requestNo))
      onDone()
    } catch (err) {
      toast.error(apiErrorMessage(activeDictionary(), err))
      onDone()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {t.shop.rejectTitle(request.requestNo, request.requester.fullName)}
        </DialogTitle>
        <DialogDescription>{t.shop.rejectText}</DialogDescription>
      </DialogHeader>
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="reject-reason">{t.shop.reason}</FieldLabel>
        <Textarea
          id="reject-reason"
          rows={2}
          maxLength={LIMITS.reasonMax}
          aria-invalid={!!error}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value)
            setError(null)
          }}
        />
        <FieldDescription>{t.shop.reasonRequired}</FieldDescription>
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          {t.shop.keepIt}
        </Button>
        <Button variant="destructive" onClick={submit} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t.shop.rejectRequest}
        </Button>
      </DialogFooter>
    </>
  )
}

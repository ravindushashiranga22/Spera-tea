import { Check, Eye, EyeOff } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { RequestStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useDates } from "@/i18n/format"
import { useI18n, useT } from "@/i18n/provider"
import type { LocalizedExtras } from "@spera-tea/shared"


const STATUS_TONE: Record<RequestStatus, string> = {
  PENDING: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-500",
  ACCEPTED: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-400/40 dark:bg-sky-400/10 dark:text-sky-400",
  PREPARING: "border-orange-300 bg-orange-50 text-orange-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-400",
  READY: "border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-500",
  DELIVERED: "border-transparent bg-muted text-muted-foreground",
  REJECTED: "border-red-300 bg-red-50 text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-400",
  CANCELLED: "border-transparent bg-muted text-muted-foreground line-through decoration-1 dark:border-red-500/30 dark:bg-transparent dark:text-red-400",
}

/**
 * The name of a status. `asRequester`: the employee's own view, where an accepted order reads "Done" – the
 * tea shop has opened it (docs/order-seen.md). The tea shop keeps "Accepted".
 */
export function useStatusLabel(asRequester = false) {
  const t = useT()
  return (status: RequestStatus) => (asRequester && status === "ACCEPTED" ? t.status.done : t.status[status])
}

export function RequestStatusBadge({ status, asRequester = false }: { status: RequestStatus; asRequester?: boolean }) {
  const label = useStatusLabel(asRequester)
  return (
    <Badge variant="outline" className={cn("font-medium", STATUS_TONE[status])}>
      {label(status)}
    </Badge>
  )
}

const OPEN: RequestStatus[] = ["PENDING", "ACCEPTED", "PREPARING", "READY"]

/**
 * The read receipt on an employee's open order (docs/order-seen.md): "Unseen" until a tea maker has the
 * order in front of them, then "Seen at 10:02". It updates live, and is announced to screen readers.
 * Orders the shop already acted on before receipts existed show nothing rather than a false "Unseen".
 */
export function SeenReceipt({ request: r, className }: { request: { status: RequestStatus; seenAt?: string | null }; className?: string }) {
  const t = useT()
  const dates = useDates()
  if (!OPEN.includes(r.status) || (!r.seenAt && r.status !== "PENDING")) return null
  const seen = !!r.seenAt
  const Icon = seen ? Eye : EyeOff
  return (
    <p
      role="status"
      data-seen={seen}
      className={cn(
        "flex items-center gap-1.5 text-xs",
        seen ? "font-medium text-sky-700 dark:text-sky-400" : "text-muted-foreground",
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {seen ? t.tea.seenAt(dates.time(r.seenAt)) : t.tea.unseen}
    </p>
  )
}

/** Waiting → Accepted ("Done" for the employee) → Delivered. Older orders still preparing or ready sit on the middle step. */
const FLOW: RequestStatus[] = ["PENDING", "ACCEPTED", "DELIVERED"]
const STEP_OF: Partial<Record<RequestStatus, number>> = { PENDING: 0, ACCEPTED: 1, PREPARING: 1, READY: 1, DELIVERED: 2 }

/** Progress along the happy path. Not shown for rejected or cancelled requests. */
export function RequestProgress({ status, asRequester = false }: { status: RequestStatus; asRequester?: boolean }) {
  const t = useT()
  const label = useStatusLabel(asRequester)
  const current = STEP_OF[status] ?? -1
  if (current < 0) return null
  return (
    <ol className="flex items-center gap-1" aria-label={t.status.progress(label(status))}>
      {FLOW.map((step, i) => {
        const done = i < current || status === "DELIVERED"
        const active = i === current && status !== "DELIVERED"
        return (
          <li key={step} className="flex min-w-0 flex-1 flex-col gap-1" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "h-1.5 rounded-full bg-muted",
                done && "bg-primary",
                active && "animate-pulse bg-primary/60 motion-reduce:animate-none",
              )}
            />
            <span className={cn("hidden min-w-0 text-[11px] leading-tight break-words text-muted-foreground sm:flex sm:items-start sm:gap-0.5", (done || active) && "text-foreground")}>
              {done && <Check className="size-3" aria-hidden />}
              {label(step)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

type ItemLine = { name: string; nameI18n?: LocalizedExtras; quantity: number }

/** "2 × Milk tea, 1 × Coffee". `name` turns an item into the text to show (its localised name). */
export const itemsSummary = (items: ItemLine[], name: (i: ItemLine) => string = (i) => i.name) =>
  items.map((i) => `${i.quantity} × ${name(i)}`).join(", ")

/** itemsSummary with item names in the current language. */
export function useItemsSummary() {
  const { localized } = useI18n()
  return (items: ItemLine[]) => itemsSummary(items, (i) => localized(i.name, i.nameI18n))
}

/** Who handled a request: the tea maker who accepted it, or the one who rejected it. */
export function handledBy(r: {
  assignedTo?: { fullName: string }
  statusHistory: { to: RequestStatus; by: { fullName: string } }[]
}): string | undefined {
  return r.assignedTo?.fullName ?? r.statusHistory.find((h) => h.to === "REJECTED")?.by.fullName
}

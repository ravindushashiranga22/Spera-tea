import { Check } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { RequestStatus } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useI18n, useT } from "@/i18n/provider"
import type { LocalizedExtras } from "@spera-tea/shared"


const STATUS_TONE: Record<RequestStatus, string> = {
  PENDING: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
  ACCEPTED: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200",
  PREPARING: "border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200",
  READY: "border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200",
  DELIVERED: "border-transparent bg-muted text-muted-foreground",
  REJECTED: "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  CANCELLED: "border-transparent bg-muted text-muted-foreground line-through decoration-1",
}

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  const t = useT()
  return (
    <Badge variant="outline" className={cn("font-medium", STATUS_TONE[status])}>
      {t.status[status]}
    </Badge>
  )
}

const FLOW: RequestStatus[] = ["PENDING", "ACCEPTED", "PREPARING", "READY", "DELIVERED"]

/** Progress along the happy path. Not shown for rejected or cancelled requests. */
export function RequestProgress({ status }: { status: RequestStatus }) {
  const t = useT()
  const current = FLOW.indexOf(status)
  if (current < 0) return null
  return (
    <ol className="flex items-center gap-1" aria-label={t.status.progress(t.status[status])}>
      {FLOW.map((step, i) => {
        const done = i < current || status === "DELIVERED"
        const active = i === current && status !== "DELIVERED"
        return (
          <li key={step} className="flex flex-1 flex-col gap-1" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "h-1.5 rounded-full bg-muted",
                done && "bg-primary",
                active && "animate-pulse bg-primary/60 motion-reduce:animate-none",
              )}
            />
            <span className={cn("hidden text-[11px] text-muted-foreground sm:flex sm:items-center sm:gap-0.5", (done || active) && "text-foreground")}>
              {done && <Check className="size-3" aria-hidden />}
              {t.status[step]}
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

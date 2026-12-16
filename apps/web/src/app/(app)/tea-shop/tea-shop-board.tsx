"use client"

import { PushSettings } from "@/components/push-settings"
import { scheduleState } from "@spera-tea/shared"
import { Clock, Coffee, Inbox, Search } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { RequestDetailDialog } from "@/components/tea/request-dialogs"
import { QueueCard, RejectDialog, markSeen, moveRequest, useNow } from "@/components/tea/queue-card"
import { RequestStatusBadge, useItemsSummary } from "@/components/tea/request-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi, useDebounced } from "@/hooks/use-api"
import { qs } from "@/lib/api"
import { useLiveRefresh } from "@/lib/realtime"
import type { Department, Paginated, RequestStatus, TeaRequest } from "@/lib/types"
import { useI18n } from "@/i18n/provider"
import { activeDictionary, apiErrorMessage } from "@/i18n/translate"

const ALL = "all"

export function TeaShopBoard() {
  return (
    <PermissionGate anyOf={["MANAGE_TEA_REQUESTS"]}>
      <Board />
    </PermissionGate>
  )
}

function startOfDay(now: number) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

/** When an order should be made: its delivery time, or when it was placed for ASAP orders. */
const dueKey = (r: TeaRequest) => new Date(r.scheduledFor ?? r.createdAt).getTime()

const COLUMN_OF: Partial<Record<RequestStatus, "incoming" | "working" | "ready">> = {
  PENDING: "incoming",
  ACCEPTED: "working",
  PREPARING: "working",
  READY: "ready",
}

/** A move shown before the server confirms it. It stops applying once the board has newer data. */
interface PendingMove {
  to: RequestStatus
  /** updatedAt of the card when it was moved. */
  from: string
  saving: boolean
}

const isOrderId = (v: string | null): v is string => !!v && /^[a-f0-9]{24}$/i.test(v)

/** Bursts of changes (your own tap, then its live echo) cause one reload, which matters on slow phones. */
function useCoalesced(fn: () => void, ms = 250) {
  const latest = useRef(fn)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    latest.current = fn
  })
  useEffect(() => () => clearTimeout(timer.current), [])
  return useCallback(() => {
    if (timer.current) return
    timer.current = setTimeout(() => {
      timer.current = undefined
      latest.current()
    }, ms)
  }, [ms])
}

function Board() {
  const now = useNow()
  const { t, localized } = useI18n()
  const itemsSummary = useItemsSummary()
  const [search, setSearch] = useState("")
  const [departmentId, setDepartmentId] = useState(ALL)
  const debounced = useDebounced(search)
  const filters = { search: debounced.trim(), departmentId: departmentId === ALL ? undefined : departmentId }
  const list = (status: string, extra: Record<string, string | number | undefined> = {}) =>
    `/tea-requests${qs({ scope: "all", status, sort: "createdAt", pageSize: 50, ...filters, ...extra })}`

  const incoming = useApi<Paginated<TeaRequest>>(list("PENDING"))
  const working = useApi<Paginated<TeaRequest>>(list("ACCEPTED,PREPARING"))
  const ready = useApi<Paginated<TeaRequest>>(list("READY"))
  const done = useApi<Paginated<TeaRequest>>(
    list("DELIVERED,REJECTED,CANCELLED", { from: startOfDay(now), sort: "-createdAt", pageSize: 8 }),
  )
  const departments = useApi<Department[]>("/departments")

  const [rejecting, setRejecting] = useState<TeaRequest | null>(null)
  const [detail, setDetail] = useState<TeaRequest | null>(null)
  const refresh = useCoalesced(() => {
    incoming.reload()
    working.reload()
    ready.reload()
    done.reload()
  })
  // Live: new requests and every status change (from any tea maker) refresh the board.
  useLiveRefresh(refresh)

  // Opening an order counts as seeing it (docs/order-seen.md).
  const open = (r: TeaRequest) => {
    setDetail(r)
    if (!r.seenAt) void markSeen(r.id)
  }

  // One tap moves the card straight away; the change is saved in the background and undone if refused.
  const [moves, setMoves] = useState<Record<string, PendingMove>>({})
  const move = async (r: TeaRequest, to: RequestStatus) => {
    setMoves((m) => ({ ...m, [r.id]: { to, from: r.updatedAt, saving: true } }))
    try {
      await moveRequest(r, to)
      setMoves((m) => (m[r.id] ? { ...m, [r.id]: { ...m[r.id]!, saving: false } } : m))
      toast.success(t.shop.movedTo(r.requestNo, t.status[to]))
    } catch (err) {
      setMoves((m) => {
        const rest = { ...m }
        delete rest[r.id]
        return rest
      })
      toast.error(apiErrorMessage(activeDictionary(), err))
    } finally {
      refresh()
    }
  }

  // Tapped phone notification (/tea-shop?order=<id>): mark it seen, then show that order. The link stays
  // in the address bar while the card is highlighted, so a reload shows the same thing.
  const router = useRouter()
  const params = useSearchParams()
  const linkedParam = params.get("order")
  const linked = isOrderId(linkedParam) ? linkedParam : null
  const [linkedOrder, setLinkedOrder] = useState<TeaRequest | null>(null)
  useEffect(() => {
    if (!linked) return
    let live = true
    void markSeen(linked, true).then((order) => live && setLinkedOrder(order))
    return () => {
      live = false
    }
  }, [linked])
  const clearLink = useCallback(() => router.replace("/tea-shop", { scroll: false }), [router])

  // Each open order once, with any pending move applied, in the column of the status it shows.
  const shown = new Map<string, TeaRequest>()
  for (const r of [...(incoming.data?.items ?? []), ...(working.data?.items ?? []), ...(ready.data?.items ?? [])]) {
    const pending = moves[r.id]
    const current = pending && pending.from === r.updatedAt ? { ...r, status: pending.to } : r
    const before = shown.get(r.id)
    if (!before || before.updatedAt < r.updatedAt) shown.set(r.id, current)
  }
  const inColumn = (id: string) => [...shown.values()].filter((r) => COLUMN_OF[r.status] === id)
  const loaded = !!(incoming.data && working.data && ready.data)

  // An open order is shown on the board: scrolled to and highlighted for a few seconds. One that was already
  // finished when the link was opened is shown in the detail dialog instead. Decided from the order as it
  // was then, so a card finished meanwhile does not pop a dialog open.
  const linkedDetail = linked && linkedOrder?.id === linked && !COLUMN_OF[linkedOrder.status] ? linkedOrder : null
  const linkedCardReady = !!linked && loaded && shown.has(linked)
  const scrolledTo = useRef<string | null>(null)
  useEffect(() => {
    if (!linked || !linkedCardReady || scrolledTo.current === linked) return
    scrolledTo.current = linked
    document.getElementById(`order-${linked}`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [linked, linkedCardReady])
  useEffect(() => {
    if (!linked || linkedDetail) return
    const timer = setTimeout(clearLink, 6_000)
    return () => clearTimeout(timer)
  }, [linked, linkedDetail, clearLink])
  const closeDetail = () => {
    setDetail(null)
    if (linkedDetail) clearLink()
  }

  const columns = [
    { id: "incoming", title: t.shop.incoming, hint: t.shop.incomingHint, data: incoming, empty: t.shop.incomingEmpty },
    { id: "working", title: t.shop.working, hint: t.shop.workingHint, data: working, empty: t.shop.workingEmpty },
    { id: "ready", title: t.shop.ready, hint: t.shop.readyHint, data: ready, empty: t.shop.readyEmpty },
  ]

  return (
    <>
      <PageHeader
        title={t.shop.title}
        description={t.shop.text}
        actions={
          <Button asChild>
            <Link href="/tea-shop/history">{t.shop.requestHistory}</Link>
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label={t.tea.searchRequests}
            placeholder={t.shop.searchAll}
            className="pl-8"
            maxLength={100}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={departmentId} onValueChange={setDepartmentId}>
          <SelectTrigger aria-label={t.shop.filterDepartment} className="w-full sm:w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t.shop.allDepartments}</SelectItem>
            {(departments.data ?? []).map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {localized(d.name, d.nameI18n)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {columns.map((c) => (
          <section key={c.id} aria-label={c.title} className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
            <header className="flex items-baseline justify-between px-1">
              <h2 className="font-semibold">
                {c.title}
                {c.data.data && (
                  <span className="ml-1.5 text-sm font-normal text-muted-foreground tabular-nums">
                    {/* Past one page the server's total is the better count. */}
                    {c.data.data.total > c.data.data.items.length ? c.data.data.total : inColumn(c.id).length}
                  </span>
                )}
              </h2>
              <span className="text-xs text-muted-foreground">{c.hint}</span>
            </header>
            {c.data.error && !c.data.data ? (
              <ErrorState message={c.data.error.message} onRetry={c.data.reload} />
            ) : !c.data.data ? (
              <Skeleton className="h-32" />
            ) : inColumn(c.id).length === 0 ? (
              <p className="flex items-center gap-2 px-1 py-6 text-sm text-muted-foreground">
                {c.id === "incoming" ? <Inbox className="size-4" aria-hidden /> : <Coffee className="size-4" aria-hidden />}
                {c.empty}
              </p>
            ) : (
              (() => {
                // Timed orders take their place by due time; ones not due yet wait under "Later today".
                const sorted = inColumn(c.id).sort((a, b) => dueKey(a) - dueKey(b))
                const later = c.id === "incoming" ? sorted.filter((r) => r.scheduledFor && scheduleState(r.scheduledFor, new Date(now)) === "UPCOMING") : []
                const card = (r: TeaRequest) => (
                  <QueueCard
                    key={r.id}
                    request={r}
                    now={now}
                    onChanged={refresh}
                    onReject={setRejecting}
                    onOpen={open}
                    onMove={move}
                    moving={moves[r.id]?.saving === true && moves[r.id]?.from === r.updatedAt}
                    focused={linked === r.id}
                  />
                )
                return (
                  <>
                    {sorted.filter((r) => !later.includes(r)).map(card)}
                    {later.length > 0 && (
                      <div className="flex flex-col gap-3 border-t border-dashed pt-3" role="group" aria-label={t.tea.laterToday}>
                        <div className="flex items-center gap-2 px-1">
                          <Clock className="size-4 text-muted-foreground" aria-hidden />
                          <h3 className="text-sm font-medium">{t.tea.laterToday}</h3>
                          <span className="text-xs text-muted-foreground tabular-nums">{later.length}</span>
                        </div>
                        <p className="px-1 text-xs text-muted-foreground">{t.tea.laterTodayText}</p>
                        {later.map(card)}
                      </div>
                    )}
                  </>
                )
              })()
            )}
          </section>
        ))}
      </div>

      <section aria-label={t.shop.finishedToday} className="flex flex-col gap-2">
        <h2 className="font-semibold">
          {t.shop.finishedToday}
          {done.data && <span className="ml-1.5 text-sm font-normal text-muted-foreground tabular-nums">{done.data.total}</span>}
        </h2>
        {done.error && !done.data ? (
          <ErrorState message={done.error.message} onRetry={done.reload} />
        ) : !done.data ? (
          <Skeleton className="h-16" />
        ) : done.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.shop.nothingFinished}</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl border">
            {done.data.items.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => open(r)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">#{r.requestNo}</span> · {r.requester.fullName} · {itemsSummary(r.items)}
                  </span>
                  <RequestStatusBadge status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <PushSettings description={t.push.shopDescription} />

      <RejectDialog
        request={rejecting}
        onClose={() => setRejecting(null)}
        onDone={() => {
          setRejecting(null)
          refresh()
        }}
      />
      <RequestDetailDialog request={detail ?? linkedDetail} onClose={closeDetail} />
    </>
  )
}

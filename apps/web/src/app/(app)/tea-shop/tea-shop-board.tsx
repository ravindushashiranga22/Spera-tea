"use client"

import { PushSettings } from "@/components/push-settings"
import { countsAsTeaShop, scheduleState } from "@spera-tea/shared"
import { Clock, Inbox, Search } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { RequestDetailDialog } from "@/components/tea/request-dialogs"
import { QueueCard, markSeen, useNow } from "@/components/tea/queue-card"
import { RequestStatusBadge, useItemsSummary } from "@/components/tea/request-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi, useDebounced } from "@/hooks/use-api"
import { api, qs } from "@/lib/api"
import { useLiveRefresh } from "@/lib/realtime"
import type { Department, Paginated, TeaRequest } from "@/lib/types"
import { useI18n } from "@/i18n/provider"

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

/**
 * Waiting orders (docs/order-seen.md). They wait here until the tea shop opens one, which accepts it: Accepted is
 * the end of an order, so it moves to Finished today.
 */
const OPEN_STATUSES = "PENDING"
/** Accepted also brings older Preparing, Ready and Delivered orders (the server widens it); all show as Accepted. */
const FINISHED_STATUSES = "ACCEPTED,REJECTED,CANCELLED"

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

  const incoming = useApi<Paginated<TeaRequest>>(list(OPEN_STATUSES))
  const done = useApi<Paginated<TeaRequest>>(
    list(FINISHED_STATUSES, { from: startOfDay(now), sort: "-createdAt", pageSize: 8 }),
  )
  const departments = useApi<Department[]>("/departments")

  const [detail, setDetail] = useState<TeaRequest | null>(null)
  const refresh = useCoalesced(() => {
    incoming.reload()
    done.reload()
  })
  // Live: new requests and every status change (from any tea maker) refresh the board.
  useLiveRefresh(refresh)

  // Opening a waiting order accepts it (Seen and Accepted for the employee, docs/order-seen.md) – but only for
  // someone who counts as the tea shop. The server applies the same rule.
  const { can } = useAuth()
  const isShop = countsAsTeaShop({ has: can })
  const open = (r: TeaRequest) => {
    setDetail(r)
    if (isShop && r.status === "PENDING") {
      void markSeen(r.id).then((order) => order && setDetail((d) => (d?.id === order.id ? order : d)))
    }
  }

  // Tapped phone notification (/tea-shop?order=<id>): a waiting order is accepted and
  // shown in a view-only panel. Closing the panel returns to the board (docs/order-seen.md).
  const router = useRouter()
  const params = useSearchParams()
  const linkedParam = params.get("order")
  const linked = isOrderId(linkedParam) ? linkedParam : null
  const [linkedOrder, setLinkedOrder] = useState<TeaRequest | null>(null)
  useEffect(() => {
    if (!linked) return
    let live = true
    // Someone who is not the tea shop (an administrator) just reads the order.
    void (isShop ? markSeen(linked) : Promise.resolve(null))
      // If the seen mark could not be saved, still show the order.
      .then((order) => order ?? api<TeaRequest>(`/tea-requests/${linked}`).catch(() => null))
      .then((order) => live && setLinkedOrder(order))
    return () => {
      live = false
    }
  }, [linked, isShop])
  const linkedDetail = linked && linkedOrder?.id === linked ? linkedOrder : null
  const closeDetail = () => {
    setDetail(null)
    if (linked) router.replace("/tea-shop", { scroll: false })
  }

  const orders = [...(incoming.data?.items ?? [])].sort((a, b) => dueKey(a) - dueKey(b))
  // Timed orders take their place by due time; ones not due yet wait under "Later today".
  const later = orders.filter((r) => r.scheduledFor && scheduleState(r.scheduledFor, new Date(now)) === "UPCOMING")
  const card = (r: TeaRequest) => <QueueCard key={r.id} request={r} now={now} onOpen={open} />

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

      <section aria-label={t.shop.incoming} className="flex flex-col gap-3 rounded-2xl bg-muted/50 p-3">
        <header className="flex items-baseline justify-between px-1">
          <h2 className="font-semibold">
            {t.shop.incoming}
            {incoming.data && <span className="ml-1.5 text-sm font-normal text-muted-foreground tabular-nums">{incoming.data.total}</span>}
          </h2>
          <span className="text-xs text-muted-foreground">{t.shop.incomingHint}</span>
        </header>
        {incoming.error && !incoming.data ? (
          <ErrorState message={incoming.error.message} onRetry={incoming.reload} />
        ) : !incoming.data ? (
          <Skeleton className="h-32" />
        ) : orders.length === 0 ? (
          <p className="flex items-center gap-2 px-1 py-6 text-sm text-muted-foreground">
            <Inbox className="size-4" aria-hidden />
            {t.shop.incomingEmpty}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{orders.filter((r) => !later.includes(r)).map(card)}</div>
            {later.length > 0 && (
              <div className="flex flex-col gap-3 border-t border-dashed pt-3" role="group" aria-label={t.tea.laterToday}>
                <div className="flex items-center gap-2 px-1">
                  <Clock className="size-4 text-muted-foreground" aria-hidden />
                  <h3 className="text-sm font-medium">{t.tea.laterToday}</h3>
                  <span className="text-xs text-muted-foreground tabular-nums">{later.length}</span>
                </div>
                <p className="px-1 text-xs text-muted-foreground">{t.tea.laterTodayText}</p>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{later.map(card)}</div>
              </div>
            )}
          </>
        )}
      </section>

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

      <RequestDetailDialog request={detail ?? linkedDetail} onClose={closeDetail} showRequester />
    </>
  )
}

"use client"

import { PushSettings } from "@/components/push-settings"
import { scheduleState } from "@spera-tea/shared"
import { Clock, Coffee, Inbox, Search } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { RequestDetailDialog } from "@/components/tea/request-dialogs"
import { QueueCard, RejectDialog, useNow } from "@/components/tea/queue-card"
import { RequestStatusBadge, useItemsSummary } from "@/components/tea/request-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi, useDebounced } from "@/hooks/use-api"
import { qs } from "@/lib/api"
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
  const refresh = () => {
    incoming.reload()
    working.reload()
    ready.reload()
    done.reload()
  }
  // Live: new requests and every status change (from any tea maker) refresh the board.
  useLiveRefresh(refresh)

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
                {c.data.data && <span className="ml-1.5 text-sm font-normal text-muted-foreground tabular-nums">{c.data.data.total}</span>}
              </h2>
              <span className="text-xs text-muted-foreground">{c.hint}</span>
            </header>
            {c.data.error && !c.data.data ? (
              <ErrorState message={c.data.error.message} onRetry={c.data.reload} />
            ) : !c.data.data ? (
              <Skeleton className="h-32" />
            ) : c.data.data.items.length === 0 ? (
              <p className="flex items-center gap-2 px-1 py-6 text-sm text-muted-foreground">
                {c.id === "incoming" ? <Inbox className="size-4" aria-hidden /> : <Coffee className="size-4" aria-hidden />}
                {c.empty}
              </p>
            ) : (
              (() => {
                // Timed orders take their place by due time; ones not due yet wait under "Later today".
                const sorted = [...c.data.data.items].sort((a, b) => dueKey(a) - dueKey(b))
                const later = c.id === "incoming" ? sorted.filter((r) => r.scheduledFor && scheduleState(r.scheduledFor, new Date(now)) === "UPCOMING") : []
                const card = (r: TeaRequest) => (
                  <QueueCard key={r.id} request={r} now={now} onChanged={refresh} onReject={setRejecting} onOpen={setDetail} />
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
                <button type="button" onClick={() => setDetail(r)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm">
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
      <RequestDetailDialog request={detail} onClose={() => setDetail(null)} />
    </>
  )
}

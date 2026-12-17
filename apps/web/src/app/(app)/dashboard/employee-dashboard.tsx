"use client"

import { BellRing, ClipboardList, Coffee, History, Info, type LucideIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { EmptyState, ErrorState, PageHeader } from "@/components/states"
import { HabitNudges, HabitPreferences } from "@/components/tea/habit-nudge"
import { OrderForm } from "@/components/tea/order-form"
import { CancelRequestDialog, RequestDetailDialog } from "@/components/tea/request-dialogs"
import { RequestStatusBadge, SeenReceipt, useItemsSummary } from "@/components/tea/request-status"
import { ScheduleBadge } from "@/components/tea/schedule"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useApi } from "@/hooks/use-api"
import { useLiveRefresh } from "@/lib/realtime"
import type { SystemSettings } from "@/lib/settings"
import type { Paginated, TeaItem, TeaRequest } from "@/lib/types"
import type { Dictionary } from "@/i18n/dictionaries"
import { PushSettings } from "@/components/push-settings"
import { useT } from "@/i18n/provider"

// Accepted is the end of an order (docs/order-seen.md); the server widens Accepted to older Delivered orders.
const OPEN = "PENDING"
const FINISHED = "ACCEPTED,REJECTED,CANCELLED"

function greeting(t: Dictionary) {
  const h = new Date().getHours()
  return h < 12 ? t.tea.goodMorning : h < 17 ? t.tea.goodAfternoon : t.tea.goodEvening
}

export function EmployeeDashboard() {
  const { me, can } = useAuth()
  const t = useT()
  const itemsSummary = useItemsSummary()
  const canOrder = can("CREATE_TEA_REQUEST")
  const canView = can("VIEW_OWN_REQUESTS")
  const menu = useApi<TeaItem[]>(canOrder ? "/tea-items" : null)
  const settings = useApi<SystemSettings>(canOrder ? "/settings" : null)
  const notice = settings.data?.requestCutoffMessage
  const open = useApi<Paginated<TeaRequest>>(canView ? `/tea-requests?status=${OPEN}&pageSize=20` : null)
  const recent = useApi<Paginated<TeaRequest>>(canView ? `/tea-requests?status=${FINISHED}&pageSize=5` : null)
  // Orders placed since midnight (this device's clock) that are finished: only the count is used.
  const [todayStart] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return encodeURIComponent(d.toISOString())
  })
  const finishedToday = useApi<Paginated<TeaRequest>>(canView ? `/tea-requests?status=${FINISHED}&from=${todayStart}&pageSize=1` : null)
  const [detail, setDetail] = useState<TeaRequest | null>(null)
  const [cancelling, setCancelling] = useState<TeaRequest | null>(null)

  const refreshLists = () => {
    open.reload()
    recent.reload()
    finishedToday.reload()
  }
  // Live: the tea shop's changes to your requests (and your other tabs) refresh these lists.
  useLiveRefresh(refreshLists)
  const ready = open.data?.items.filter((r) => r.status === "READY") ?? []

  return (
    <>
      <PageHeader title={`${greeting(t)}, ${me?.fullName.split(" ")[0] ?? ""}`} description={t.tea.dashboardText} />

      {ready.length > 0 && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-400 bg-emerald-50 px-4 py-3 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-400">
          <BellRing className="size-5 shrink-0" aria-hidden />
          <p className="text-sm">
            <span className="font-medium">{t.tea.teaReady}</span> {ready.map((r) => `#${r.requestNo}`).join(", ")}
          </p>
        </div>
      )}

      {notice && (
        <div role="note" className="flex items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
          <Info className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="break-words">{notice}</p>
        </div>
      )}

      {canOrder && <HabitNudges menu={menu.data} onPlaced={refreshLists} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {canOrder ? (
          <OrderForm menu={menu.data} error={menu.error} onRetry={menu.reload} onPlaced={refreshLists} />
        ) : (
          <EmptyState icon={ClipboardList} title={t.tea.noOrderingTitle} description={t.tea.noOrderingText} />
        )}

        {canView && (
          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {t.tea.inProgress}
                  <CountBadge value={open.data?.total} label={t.tea.activeCount} />
                </CardTitle>
                <CardDescription>{t.tea.inProgressText}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {open.error && !open.data ? (
                  <ErrorState message={open.error.message} onRetry={open.reload} />
                ) : !open.data ? (
                  <Skeleton className="h-24" />
                ) : open.data.items.length === 0 ? (
                  <EmptyHint icon={Coffee} text={t.tea.noOpen} />
                ) : (
                  open.data.items.map((r) => (
                    <div key={r.id} className="flex flex-col gap-3 rounded-xl border p-3 dark:border-input dark:bg-secondary">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" className="min-h-11 text-left sm:min-h-0" onClick={() => setDetail(r)}>
                          <span className="block text-sm font-medium underline-offset-4 hover:underline">#{r.requestNo}</span>
                          <span className="block text-sm text-muted-foreground">{itemsSummary(r.items)}</span>
                        </button>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <RequestStatusBadge status={r.status} asRequester />
                          <ScheduleBadge request={r} />
                        </div>
                      </div>
                      {/* The status badge says where the order is; the full stage bar stays in its details. */}
                      <SeenReceipt request={r} />
                      {r.canCancel && (
                        <div>
                          <Button variant="outline" size="sm" onClick={() => setCancelling(r)}>
                            {t.tea.cancel}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {t.tea.recentlyFinished}
                  <CountBadge value={finishedToday.data?.total} label={t.tea.todayCount} />
                </CardTitle>
                <CardAction>
                  <Button variant="link" size="sm" asChild>
                    <Link href="/requests">{t.tea.allRequests}</Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {recent.error ? (
                  <ErrorState message={recent.error.message} onRetry={recent.reload} />
                ) : !recent.data ? (
                  <Skeleton className="h-16" />
                ) : recent.data.items.length === 0 ? (
                  <EmptyHint icon={History} text={t.tea.nothingYet} />
                ) : (
                  <ul className="flex flex-col divide-y">
                    {recent.data.items.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => setDetail(r)} className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left text-sm">
                          <span className="min-w-0 truncate">
                            #{r.requestNo} · {itemsSummary(r.items)}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {r.scheduledFor && <ScheduleBadge request={r} />}
                            <RequestStatusBadge status={r.status} asRequester />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      <PushSettings />
      {canOrder && <HabitPreferences />}

      <RequestDetailDialog request={detail} onClose={() => setDetail(null)} asRequester />
      <CancelRequestDialog
        request={cancelling}
        onClose={() => {
          setCancelling(null)
          refreshLists()
        }}
        onCancelled={() => {
          setCancelling(null)
          refreshLists()
        }}
      />
    </>
  )
}

/** Small count next to a section title; hidden until the number is known. */
function CountBadge({ value, label }: { value: number | undefined; label: (n: number) => string }) {
  if (value === undefined) return null
  return (
    <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums">{label(value)}</span>
  )
}

function EmptyHint({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden>
        <Icon className="size-4" />
      </span>
      <p>{text}</p>
    </div>
  )
}

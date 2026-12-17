"use client"

import { History, Search } from "lucide-react"
import { useState } from "react"
import { Pagination } from "@/components/admin/pagination"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { CancelRequestDialog, RequestDetailDialog } from "@/components/tea/request-dialogs"
import { RequestStatusBadge, useItemsSummary } from "@/components/tea/request-status"
import { ScheduleBadge } from "@/components/tea/schedule"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi, useDebounced } from "@/hooks/use-api"
import { useLiveRefresh } from "@/lib/realtime"
import { qs } from "@/lib/api"
import type { Paginated, RequestStatus, TeaRequest } from "@/lib/types"
import type { Dictionary } from "@/i18n/dictionaries"
import { useDates } from "@/i18n/format"
import { useT } from "@/i18n/provider"

const ALL = "all"
const filters = (t: Dictionary): { value: string; label: string }[] => [
  { value: ALL, label: t.tea.allStatuses },
  { value: "PENDING,ACCEPTED,PREPARING,READY", label: t.tea.inProgress },
  ...(["DELIVERED", "REJECTED", "CANCELLED"] as RequestStatus[]).map((s) => ({ value: s, label: t.status[s] })),
]

export function RequestHistory() {
  return (
    <PermissionGate anyOf={["VIEW_OWN_REQUESTS"]}>
      <History_ />
    </PermissionGate>
  )
}

function History_() {
  const t = useT()
  const itemsSummary = useItemsSummary()
  const { dateTime } = useDates()
  const [status, setStatus] = useState(ALL)
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const debounced = useDebounced(search)
  const list = useApi<Paginated<TeaRequest>>(
    `/tea-requests${qs({ page, pageSize: 20, status: status === ALL ? undefined : status, search: debounced.trim() })}`,
  )
  useLiveRefresh(list.reload)
  const [detail, setDetail] = useState<TeaRequest | null>(null)
  const [cancelling, setCancelling] = useState<TeaRequest | null>(null)

  return (
    <>
      <PageHeader title={t.tea.myRequests} description={t.tea.myRequestsText} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label={t.tea.searchRequests}
            placeholder={t.tea.searchMine}
            className="pl-8"
            maxLength={100}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v)
            setPage(1)
          }}
        >
          <SelectTrigger aria-label={t.tea.filterStatus} className="w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {filters(t).map((f) => (
              <SelectItem key={f.value} value={f.value}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <TableSkeleton />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          icon={History}
          title={status === ALL && !debounced ? t.tea.noRequestsYet : t.tea.noMatching}
          description={status === ALL && !debounced ? t.tea.ordersAppear : t.tea.tryDifferent}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <Table data-stack>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.tea.colRequest}</TableHead>
                  <TableHead>{t.tea.colItems}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead>{t.tea.colPlaced}</TableHead>
                  <TableHead className="w-px text-right">
                    <span className="sr-only">{t.common.actions}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <button type="button" className="inline-flex min-h-11 min-w-11 items-center font-medium underline-offset-4 hover:underline sm:min-h-0" onClick={() => setDetail(r)}>
                        #{r.requestNo}
                      </button>
                    </TableCell>
                    <TableCell data-label={t.tea.colItems} className="sm:max-w-64 sm:truncate">{itemsSummary(r.items)}</TableCell>
                    <TableCell data-label={t.common.status}>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:justify-start">
                        <RequestStatusBadge status={r.status} asRequester />
                        <ScheduleBadge request={r} />
                      </div>
                    </TableCell>
                    <TableCell data-label={t.tea.colPlaced} className="text-xs text-muted-foreground">
                      {dateTime(r.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.canCancel && (
                        <Button variant="ghost" size="sm" onClick={() => setCancelling(r)}>
                          {t.tea.cancel}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      )}

      <RequestDetailDialog request={detail} onClose={() => setDetail(null)} asRequester />
      <CancelRequestDialog
        request={cancelling}
        onClose={() => {
          setCancelling(null)
          list.reload()
        }}
        onCancelled={() => {
          setCancelling(null)
          list.reload()
        }}
      />
    </>
  )
}

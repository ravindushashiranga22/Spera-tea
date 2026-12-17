"use client"

import { History, Search, X } from "lucide-react"
import { useState } from "react"
import { Pagination } from "@/components/admin/pagination"
import { useAuth } from "@/components/auth/auth-provider"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { RequestDetailDialog } from "@/components/tea/request-dialogs"
import { RequestStatusBadge, handledBy, useItemsSummary } from "@/components/tea/request-status"
import { ScheduleBadge } from "@/components/tea/schedule"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi, useDebounced } from "@/hooks/use-api"
import { useLiveRefresh } from "@/lib/realtime"
import { qs } from "@/lib/api"
import type { Department, Employee, Paginated, RequestStatus, TeaRequest } from "@/lib/types"
import { useDates } from "@/i18n/format"
import { useI18n } from "@/i18n/provider"

const ALL = "all"
// Accepted also finds older Preparing, Ready and Delivered orders (docs/order-seen.md).
const STATUSES: RequestStatus[] = ["PENDING", "ACCEPTED", "REJECTED", "CANCELLED"]

/** `YYYY-MM-DD` in the browser's time zone, `daysAgo` days before today. */
export function localDay(daysAgo = 0) {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const todayLocal = () => localDay()

/** From the start of local day `first` to the end of local day `last`, as ISO instants for the API. */
export function dayRange(first: string, last: string = first) {
  const [y1, m1, d1] = first.split("-").map(Number)
  const [y2, m2, d2] = last.split("-").map(Number)
  return {
    from: new Date(y1!, m1! - 1, d1!, 0, 0, 0, 0).toISOString(),
    to: new Date(y2!, m2! - 1, d2!, 23, 59, 59, 999).toISOString(),
  }
}


/** Tea shop: one day at a time. */
export function TeaShopHistory() {
  return (
    <PermissionGate anyOf={["VIEW_ALL_REQUESTS"]}>
      <HistoryTable variant="day" />
    </PermissionGate>
  )
}

/** Admin request monitoring: any date range, filter by employee. */
export function AllRequests() {
  return (
    <PermissionGate anyOf={["VIEW_ALL_REQUESTS"]}>
      <HistoryTable variant="range" />
    </PermissionGate>
  )
}

function HistoryTable({ variant }: { variant: "day" | "range" }) {
  const { can } = useAuth()
  const { t, localized } = useI18n()
  const { time, dateTime } = useDates()
  const itemsSummary = useItemsSummary()
  const ranged = variant === "range"
  const [day, setDay] = useState(todayLocal)
  const [fromDay, setFromDay] = useState(() => localDay(6))
  const [toDay, setToDay] = useState(todayLocal)
  const [employee, setEmployee] = useState<{ id: string; fullName: string } | null>(null)
  // Choosing from a list of employees needs MANAGE_EMPLOYEES; anyone can click a name in the table.
  const canListEmployees = ranged && can("MANAGE_EMPLOYEES")
  const employees = useApi<Paginated<Employee>>(canListEmployees ? "/employees?pageSize=100&sort=fullName" : null)
  const [status, setStatus] = useState(ALL)
  const [departmentId, setDepartmentId] = useState(ALL)
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const debounced = useDebounced(search)
  const range = ranged ? (fromDay && toDay && fromDay <= toDay ? dayRange(fromDay, toDay) : {}) : day ? dayRange(day) : {}
  const list = useApi<Paginated<TeaRequest>>(
    `/tea-requests${qs({
      scope: "all",
      page,
      pageSize: 25,
      sort: "-createdAt",
      status: status === ALL ? undefined : status,
      departmentId: departmentId === ALL ? undefined : departmentId,
      requestedBy: employee?.id,
      search: debounced.trim(),
      ...range,
    })}`,
  )
  useLiveRefresh(list.reload)
  const departments = useApi<Department[]>("/departments")
  const [detail, setDetail] = useState<TeaRequest | null>(null)
  const reset = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v)
    setPage(1)
  }

  return (
    <>
      {ranged ? (
        <PageHeader title={t.shop.allRequestsTitle} description={t.shop.allRequestsText} />
      ) : (
        <PageHeader title={t.shop.requestHistory} description={t.shop.historyText} />
      )}
      <div className={ranged ? "grid gap-2 sm:grid-cols-2 lg:grid-cols-4 lg:items-end" : "grid gap-2 sm:grid-cols-2 lg:grid-cols-[auto_1fr_auto_auto] lg:items-end"}>
        {ranged ? (
          <>
            <div className="flex flex-col gap-1">
              <Label htmlFor="from-day">{t.shop.from}</Label>
              <Input id="from-day" type="date" value={fromDay} max={toDay || todayLocal()} onChange={(e) => reset(setFromDay)(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="to-day">{t.shop.to}</Label>
              <Input id="to-day" type="date" value={toDay} min={fromDay} max={todayLocal()} onChange={(e) => reset(setToDay)(e.target.value)} />
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-1">
            <Label htmlFor="day">{t.shop.day}</Label>
            <Input id="day" type="date" value={day} max={todayLocal()} onChange={(e) => reset(setDay)(e.target.value)} className="w-full lg:w-44" />
          </div>
        )}
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label={t.tea.searchRequests}
            placeholder={t.shop.searchAll}
            className="pl-8"
            maxLength={100}
            value={search}
            onChange={(e) => reset(setSearch)(e.target.value)}
          />
        </div>
        <Select value={status} onValueChange={reset(setStatus)}>
          <SelectTrigger aria-label={t.tea.filterStatus} className="w-full lg:w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t.tea.allStatuses}</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {t.status[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={departmentId} onValueChange={reset(setDepartmentId)}>
          <SelectTrigger aria-label={t.shop.filterDepartment} className="w-full lg:w-48">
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
        {canListEmployees && (
          <Select
            value={employee?.id ?? ALL}
            onValueChange={(v) => reset(setEmployee)(v === ALL ? null : (employees.data?.items.find((e) => e.id === v) ?? null))}
          >
            <SelectTrigger aria-label={t.shop.filterEmployee} className="w-full">
              <SelectValue placeholder={t.shop.allEmployees}>{employee ? employee.fullName : t.shop.allEmployees}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t.shop.allEmployees}</SelectItem>
              {(employees.data?.items ?? []).map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.fullName} · {e.employeeId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      {employee && (
        <div className="flex items-center gap-2 text-sm">
          <span>
            {t.shop.showingFrom} <span className="font-medium">{employee.fullName}</span>
          </span>
          <Button variant="ghost" size="sm" onClick={() => reset(setEmployee)(null)}>
            <X /> {t.shop.clear}
          </Button>
        </div>
      )}
      {ranged && fromDay > toDay && <p className="text-sm text-destructive">{t.shop.fromBeforeTo}</p>}

      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <TableSkeleton />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={History} title={t.shop.noRequests} description={ranged ? t.shop.noMatchRange : t.shop.noMatchDay} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <Table data-stack>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.tea.colRequest}</TableHead>
                  <TableHead>{t.shop.colEmployee}</TableHead>
                  <TableHead>{t.tea.colItems}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead>{t.shop.colHandledBy}</TableHead>
                  <TableHead>{t.tea.colPlaced}</TableHead>
                  <TableHead>{t.shop.colFinished}</TableHead>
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
                    <TableCell data-label={t.shop.colEmployee}>
                      {ranged ? (
                        <button
                          type="button"
                          className="min-h-11 text-left underline-offset-4 hover:underline sm:min-h-0"
                          title={t.shop.onlyThisEmployee}
                          onClick={() => reset(setEmployee)({ id: r.requester.id, fullName: r.requester.fullName })}
                        >
                          {r.requester.fullName}
                        </button>
                      ) : (
                        <div>{r.requester.fullName}</div>
                      )}
                      <div className="text-xs text-muted-foreground">{r.requester.department.name}</div>
                    </TableCell>
                    <TableCell data-label={t.tea.colItems} className="sm:max-w-56 sm:truncate">{itemsSummary(r.items)}</TableCell>
                    <TableCell data-label={t.common.status}>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:justify-start">
                        <RequestStatusBadge status={r.status} />
                        <ScheduleBadge request={r} audience="shop" />
                      </div>
                    </TableCell>
                    <TableCell data-label={t.shop.colHandledBy} className="text-sm">{handledBy(r) ?? "—"}</TableCell>
                    <TableCell data-label={t.tea.colPlaced} className="text-xs text-muted-foreground tabular-nums sm:min-w-20 sm:whitespace-normal">{ranged ? dateTime(r.createdAt) : time(r.createdAt)}</TableCell>
                    <TableCell data-label={t.shop.colFinished} className="text-xs text-muted-foreground tabular-nums sm:min-w-20 sm:whitespace-normal">{ranged ? dateTime(r.completedAt) : time(r.completedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      )}
      <RequestDetailDialog request={detail} onClose={() => setDetail(null)} />
    </>
  )
}

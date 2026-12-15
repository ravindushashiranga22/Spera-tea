"use client"

import type { AuditLogDto } from "@spera-tea/shared"
import { ScrollText } from "lucide-react"
import { useState } from "react"
import { Pagination } from "@/components/admin/pagination"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi } from "@/hooks/use-api"
import { qs } from "@/lib/api"
import { actionLabel, changeLines, targetLabel } from "@/lib/audit-format"
import type { Paginated } from "@/lib/types"
import { dayRange } from "../../tea-shop/history/tea-shop-history"
import { useDates } from "@/i18n/format"
import { useT } from "@/i18n/provider"

const ALL = "all"

export function AuditLogView() {
  return (
    <PermissionGate anyOf={["VIEW_AUDIT_LOGS"]}>
      <AuditTable />
    </PermissionGate>
  )
}

function AuditTable() {
  const t = useT()
  const { dateTime } = useDates()
  const [action, setAction] = useState(ALL)
  const [fromDay, setFromDay] = useState("")
  const [toDay, setToDay] = useState("")
  const [page, setPage] = useState(1)
  const actions = useApi<string[]>("/audit-logs/actions")
  const range = {
    ...(fromDay ? { from: dayRange(fromDay).from } : {}),
    ...(toDay ? { to: dayRange(toDay).to } : {}),
  }
  const badRange = !!fromDay && !!toDay && fromDay > toDay
  const list = useApi<Paginated<AuditLogDto>>(
    badRange ? null : `/audit-logs${qs({ page, pageSize: 30, action: action === ALL ? undefined : action, ...range })}`,
  )
  const reset = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v)
    setPage(1)
  }

  return (
    <>
      <PageHeader title={t.audit.title} description={t.audit.text} />
      <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
        <div className="col-span-2 flex flex-col gap-1">
          <Label id="action-label">{t.audit.action}</Label>
          <Select value={action} onValueChange={reset(setAction)}>
            <SelectTrigger aria-labelledby="action-label" className="w-full sm:w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t.audit.allActions}</SelectItem>
              {(actions.data ?? []).map((a) => (
                <SelectItem key={a} value={a}>
                  {actionLabel(a, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="audit-from">{t.reports.from}</Label>
          <Input id="audit-from" type="date" value={fromDay} onChange={(e) => reset(setFromDay)(e.target.value)} className="w-full sm:w-40" />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="audit-to">{t.reports.to}</Label>
          <Input id="audit-to" type="date" value={toDay} onChange={(e) => reset(setToDay)(e.target.value)} className="w-full sm:w-40" />
        </div>
      </div>
      {badRange && <p className="text-sm text-destructive">{t.audit.badRange}</p>}

      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        !badRange && <TableSkeleton />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={ScrollText} title={t.audit.nothing} description={t.audit.nothingText} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <Table data-stack>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.audit.when}</TableHead>
                  <TableHead>{t.audit.who}</TableHead>
                  <TableHead>{t.audit.action}</TableHead>
                  <TableHead>{t.audit.changes}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.items.map((e) => {
                  const lines = changeLines(e.changes, t)
                  return (
                    <TableRow key={e.id} className="align-top">
                      <TableCell className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {dateTime(e.createdAt)}
                      </TableCell>
                      <TableCell data-label={t.audit.who} className="text-sm">{e.actor?.fullName ?? <span className="text-muted-foreground">{t.audit.system}</span>}</TableCell>
                      <TableCell data-label={t.audit.action} className="max-sm:whitespace-normal">
                        <div className="text-sm font-medium">{actionLabel(e.action, t)}</div>
                        {e.targetType && (
                          // Long record ids may break on phones instead of widening the card.
                          <div className="text-xs text-muted-foreground max-sm:break-all">
                            {e.targetType}
                            {e.targetId ? ` · ${targetLabel(e.targetType, e.targetId, t)}` : ""}
                          </div>
                        )}
                      </TableCell>
                      <TableCell data-label={t.audit.changes} className="max-w-md text-xs break-words whitespace-normal">
                        {lines.length === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <ul className="flex flex-col gap-0.5">
                            {lines.map((l, i) => (
                              <li key={i}>{l}</li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      )}
    </>
  )
}

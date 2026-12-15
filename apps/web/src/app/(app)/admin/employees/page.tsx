"use client"

import { Check, MoreHorizontal, Plus, Search, Users, X } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"
import { ApproveDialog } from "@/components/admin/approve-dialog"
import { PendingSignupsBanner, announcePendingSignupsChanged, usePendingSignups } from "@/components/admin/pending-signups"
import { ConfirmDialog, type ConfirmRequest } from "@/components/admin/confirm-dialog"
import { EmployeeFormDialog, EmployeeRolesDialog } from "@/components/admin/employee-dialogs"
import { Pagination } from "@/components/admin/pagination"
import { StatusBadge } from "@/components/admin/status-badge"
import { TempPasswordDialog } from "@/components/admin/temp-password-dialog"
import { useAuth } from "@/components/auth/auth-provider"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useApi, useDebounced } from "@/hooks/use-api"
import { api, qs } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Department, Employee, Paginated, Role } from "@/lib/types"
import { useDates } from "@/i18n/format"
import { useI18n } from "@/i18n/provider"

const ALL = "all"
const PAGE_SIZE = 20

export default function EmployeesPage() {
  return (
    <PermissionGate anyOf={["MANAGE_EMPLOYEES"]}>
      <Employees />
    </PermissionGate>
  )
}

function Employees() {
  const { me, can } = useAuth()
  const { t, localized } = useI18n()
  const { dateTime } = useDates()
  const canAssignRoles = can("MANAGE_ROLES")
  const [search, setSearch] = useState("")
  const [departmentId, setDepartmentId] = useState(ALL)
  const [roleId, setRoleId] = useState(ALL)
  // /admin/employees?status=PENDING (from the Overview banner or a sign-up notification) opens on the waiting list.
  const searchParams = useSearchParams()
  const [status, setStatus] = useState(searchParams.get("status") === "PENDING" ? "PENDING" : ALL)
  const [page, setPage] = useState(1)
  const debouncedSearch = useDebounced(search)

  const list = useApi<Paginated<Employee>>(
    `/employees${qs({
      page,
      pageSize: PAGE_SIZE,
      search: debouncedSearch.trim(),
      departmentId: departmentId === ALL ? undefined : departmentId,
      roleId: roleId === ALL ? undefined : roleId,
      status: status === ALL ? undefined : status,
    })}`,
  )
  // Sign-ups waiting for approval, shown as a banner whatever the filters are.
  const pending = usePendingSignups()
  const departments = useApi<Department[]>("/departments")
  const roles = useApi<Paginated<Role>>(canAssignRoles ? "/roles?pageSize=100" : null)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Employee | null>(null)
  const [rolesFor, setRolesFor] = useState<Employee | null>(null)
  const [tempPassword, setTempPassword] = useState<{ name: string; email: string; password: string } | null>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const [approving, setApproving] = useState<Employee | null>(null)

  const filter = (setter: (v: string) => void) => (v: string) => {
    setter(v)
    setPage(1)
  }

  const toggleStatus = (e: Employee) =>
    setConfirm({
      title: e.status === "ACTIVE" ? t.people.deactivateTitle(e.fullName) : t.people.activateTitle(e.fullName),
      description:
        e.status === "ACTIVE"
          ? t.people.deactivateText
          : t.people.activateText,
      confirmLabel: e.status === "ACTIVE" ? t.people.deactivate : t.people.activate,
      destructive: e.status === "ACTIVE",
      onConfirm: async () => {
        try {
          await api(`/employees/${e.id}/status`, { method: "PATCH", body: { status: e.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" } })
          toast.success(e.status === "ACTIVE" ? t.people.deactivated : t.people.activated)
          list.reload()
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const reject = (e: Employee) =>
    setConfirm({
      title: t.people.rejectTitle(e.fullName),
      description: t.people.rejectText,
      confirmLabel: t.people.reject,
      destructive: true,
      onConfirm: async () => {
        try {
          await api(`/employees/${e.id}/status`, { method: "PATCH", body: { status: "INACTIVE" } })
          toast.success(t.people.rejectedName(e.fullName))
          list.reload()
          announcePendingSignupsChanged()
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const resetPassword = (e: Employee) =>
    setConfirm({
      title: t.people.resetTitle(e.fullName),
      description: t.people.resetText,
      confirmLabel: t.people.resetPassword,
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await api<{ temporaryPassword: string }>(`/employees/${e.id}/reset-password`, { method: "POST" })
          setTempPassword({ name: e.fullName, email: e.email, password: res.temporaryPassword })
          list.reload()
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const data = list.data
  return (
    <>
      <PageHeader
        title={t.people.title}
        description={t.people.text}
        actions={
          <Button
            onClick={() => {
              setEditing(null)
              setFormOpen(true)
            }}
          >
            <Plus /> {t.people.addEmployee}
          </Button>
        }
      />

      {status !== "PENDING" && (
        <PendingSignupsBanner
          count={pending.count}
          action={
            <Button size="sm" variant="outline" onClick={() => filter(setStatus)("PENDING")}>
              {t.people.review}
            </Button>
          }
        />
      )}

      <div className="flex flex-col gap-2 lg:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label={t.people.search}
            placeholder={t.people.searchPlaceholder}
            className="pl-8"
            value={search}
            maxLength={100}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <FilterSelect label={t.people.filterBy(t.people.department)} allLabel={t.people.allDepartments} value={departmentId} onChange={filter(setDepartmentId)} options={(departments.data ?? []).map((d) => ({ value: d.id, label: localized(d.name, d.nameI18n) }))} />
        {canAssignRoles && (
          <FilterSelect label={t.people.filterBy(t.people.role)} allLabel={t.people.allRoles} value={roleId} onChange={filter(setRoleId)} options={(roles.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))} />
        )}
        <FilterSelect label={t.people.filterBy(t.people.status)} allLabel={t.people.allStatuses} value={status} onChange={filter(setStatus)} options={[{ value: "ACTIVE", label: t.common.active }, { value: "PENDING", label: t.people.waitingApproval }, { value: "INACTIVE", label: t.common.inactive }]} />
      </div>

      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !data ? (
        <TableSkeleton />
      ) : data.items.length === 0 ? (
        <EmptyState icon={Users} title={t.people.noneFound} description={t.people.tryDifferent} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border">
            <Table data-stack>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.people.colName}</TableHead>
                  <TableHead className="whitespace-normal">{t.people.colEmployeeId}</TableHead>
                  <TableHead className="whitespace-normal">{t.people.colDepartment}</TableHead>
                  <TableHead>{t.people.colRoles}</TableHead>
                  <TableHead className="whitespace-normal">{t.common.status}</TableHead>
                  <TableHead className="whitespace-normal">{t.people.colLastSignIn}</TableHead>
                  <TableHead className="w-px text-right">
                    <span className="sr-only">{t.common.actions}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((e) => {
                  const isSelf = e.id === me?.id
                  return (
                    <TableRow key={e.id} aria-busy={list.loading}>
                      <TableCell>
                        <div className="font-medium">{e.fullName}</div>
                        <div className="text-xs text-muted-foreground">{e.email}</div>
                      </TableCell>
                      <TableCell data-label={t.people.colEmployeeId} className="font-mono text-xs">{e.employeeId}</TableCell>
                      <TableCell data-label={t.people.colDepartment}>{e.department ? localized(e.department.name, e.department.nameI18n) : "—"}</TableCell>
                      <TableCell data-label={t.people.colRoles}>
                        <div className="flex flex-wrap justify-end gap-1 sm:justify-start">
                          {e.roles.length === 0 && <span className="text-xs text-muted-foreground">{t.common.none}</span>}
                          {e.roles.map((r) => (
                            <Badge key={r.id} variant={r.isActive ? "secondary" : "outline"}>
                              {r.name}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      {/* Status and date may wrap: Sinhala and Tamil labels are long, and the row must keep its buttons in view. */}
                      <TableCell data-label={t.common.status} className="whitespace-normal">
                        {e.status === "PENDING" ? (
                          <Badge className="max-w-40 rounded-md whitespace-normal text-left leading-tight border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200" variant="outline">
                            {t.people.waitingApproval}
                          </Badge>
                        ) : (
                          <StatusBadge active={e.status === "ACTIVE"} activeLabel={t.common.active} inactiveLabel={t.common.inactive} />
                        )}
                        {e.mustChangePassword && <div className="mt-1 text-xs text-muted-foreground">{t.people.temporaryPassword}</div>}
                      </TableCell>
                      <TableCell data-label={t.people.colLastSignIn} className="text-xs text-muted-foreground sm:min-w-24 sm:whitespace-normal">
                        {e.lastLoginAt ? dateTime(e.lastLoginAt) : t.common.never}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-nowrap sm:gap-1.5">
                          {e.status === "PENDING" && (
                            <>
                              {/* Labels on phones (card layout) and very wide screens; icons with a tooltip in between, so the row fits. */}
                              <Button size="sm" onClick={() => setApproving(e)} aria-label={t.people.approveName(e.fullName)} title={t.people.approve}>
                                <Check aria-hidden /> <span className="sm:max-2xl:sr-only">{t.people.approve}</span>
                              </Button>
                              <Button size="sm" variant="destructive" onClick={() => reject(e)} aria-label={t.people.rejectName(e.fullName)} title={t.people.reject}>
                                <X aria-hidden /> <span className="sm:max-2xl:sr-only">{t.people.reject}</span>
                              </Button>
                            </>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={t.people.actionsFor(e.fullName)}>
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onSelect={() => {
                                  setEditing(e)
                                  setFormOpen(true)
                                }}
                              >
                                {t.people.editDetails}
                              </DropdownMenuItem>
                              {canAssignRoles && (
                                <DropdownMenuItem disabled={isSelf} onSelect={() => setRolesFor(e)}>
                                  {t.people.changeRoles}
                                </DropdownMenuItem>
                              )}
                              {e.status !== "PENDING" && (
                                <DropdownMenuItem disabled={isSelf} onSelect={() => resetPassword(e)}>
                                  {t.people.resetPassword}
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              {e.status === "PENDING" ? (
                                <>
                                  <DropdownMenuItem onSelect={() => setApproving(e)}>{t.people.approve}</DropdownMenuItem>
                                  <DropdownMenuItem variant="destructive" onSelect={() => reject(e)}>
                                    {t.people.reject}
                                  </DropdownMenuItem>
                                </>
                              ) : (
                                <DropdownMenuItem disabled={isSelf} variant={e.status === "ACTIVE" ? "destructive" : "default"} onSelect={() => toggleStatus(e)}>
                                  {e.status === "ACTIVE" ? t.people.deactivate : t.people.activate}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}

      <EmployeeFormDialog
        open={formOpen}
        employee={editing}
        departments={departments.data ?? []}
        roles={roles.data?.items ?? []}
        canAssignRoles={canAssignRoles}
        onClose={() => setFormOpen(false)}
        onSaved={(result) => {
          setFormOpen(false)
          list.reload()
          if (result.temporaryPassword) {
            setTempPassword({ name: result.employee.fullName, email: result.employee.email, password: result.temporaryPassword })
          }
        }}
      />
      <EmployeeRolesDialog
        employee={rolesFor}
        roles={roles.data?.items ?? []}
        onClose={() => setRolesFor(null)}
        onSaved={() => {
          setRolesFor(null)
          list.reload()
        }}
      />
      <TempPasswordDialog value={tempPassword} onClose={() => setTempPassword(null)} />
      <ApproveDialog
        key={approving?.id ?? "none"}
        employee={approving}
        departments={(departments.data ?? []).filter((d) => d.isActive)}
        onClose={() => setApproving(null)}
        onApproved={() => {
          setApproving(null)
          list.reload()
          announcePendingSignupsChanged()
        }}
      />
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

function FilterSelect({
  label,
  allLabel,
  value,
  onChange,
  options,
}: {
  label: string
  allLabel: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full lg:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

"use client"

import type { PermissionCode } from "@spera-tea/shared"
import { ArrowLeft, Loader2, Trash2 } from "lucide-react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { ConfirmDialog, type ConfirmRequest } from "@/components/admin/confirm-dialog"
import { Pagination } from "@/components/admin/pagination"
import { PrivilegeEditor } from "@/components/admin/privilege-editor"
import { StatusBadge } from "@/components/admin/status-badge"
import { useAuth } from "@/components/auth/auth-provider"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Employee, Paginated, PermissionInfo, Role } from "@/lib/types"
import { useI18n } from "@/i18n/provider"

export default function RoleDetailPage() {
  return (
    <PermissionGate anyOf={["MANAGE_ROLES"]}>
      <RoleLoader />
    </PermissionGate>
  )
}

function RoleLoader() {
  const { id } = useParams<{ id: string }>()
  const role = useApi<Role>(`/roles/${id}`)
  if (role.error) return <ErrorState message={role.error.message} onRetry={role.reload} />
  if (!role.data) return <TableSkeleton rows={6} />
  // Remount the editor whenever the saved role changes, so its form state starts from the server copy.
  return <RoleDetail key={`${role.data.id}:${role.data.updatedAt}`} r={role.data} reloadRole={role.reload} />
}

function RoleDetail({ r, reloadRole }: { r: Role; reloadRole: () => void }) {
  const router = useRouter()
  const { me, can, refresh } = useAuth()
  const { t, localized } = useI18n()
  const catalog = useApi<PermissionInfo[]>("/permissions")
  const [usersPage, setUsersPage] = useState(1)
  const users = useApi<Paginated<Employee>>(`/roles/${r.id}/users?page=${usersPage}&pageSize=10`)

  const [name, setName] = useState(r.name)
  const [description, setDescription] = useState(r.description ?? "")
  const [savingDetails, setSavingDetails] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)

  const held = useMemo(() => new Set<string>(me?.permissions ?? []), [me])
  const canEditPermissions = can("MANAGE_PERMISSIONS")

  const userCount = r.userCount ?? 0

  const saveDetails = async () => {
    setSavingDetails(true)
    try {
      await api(`/roles/${r.id}`, { method: "PUT", body: { name, description } })
      toast.success(t.roles.saved)
      reloadRole()
    } catch (err) {
      handleFormError(err)
    } finally {
      setSavingDetails(false)
    }
  }

  const toggleActive = () =>
    setConfirm({
      title: r.isActive ? t.roles.deactivateTitle(r.name) : t.roles.activateTitle(r.name),
      description: r.isActive ? t.roles.deactivateText(userCount) : t.roles.activateText,
      confirmLabel: r.isActive ? t.people.deactivate : t.people.activate,
      destructive: r.isActive,
      onConfirm: async () => {
        try {
          await api(`/roles/${r.id}`, { method: "PUT", body: { isActive: !r.isActive } })
          toast.success(r.isActive ? t.roles.deactivated : t.roles.activated)
          reloadRole()
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const toggleSignup = () =>
    setConfirm({
      title: r.selfRegistration ? t.roles.closeSignUpTitle(r.name) : t.roles.openSignUpTitle(r.name),
      description: r.selfRegistration ? t.roles.closeSignUpText : t.roles.openSignUpText(r.permissionCodes.length),
      confirmLabel: r.selfRegistration ? t.roles.closeForSignUp : t.roles.openForSignUp,
      destructive: false,
      onConfirm: async () => {
        try {
          await api(`/roles/${r.id}`, { method: "PUT", body: { selfRegistration: !r.selfRegistration } })
          toast.success(r.selfRegistration ? t.roles.closedSignUp : t.roles.openedSignUp)
          reloadRole()
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const savePermissions = async (codes: PermissionCode[]) => {
    try {
      await api(`/roles/${r.id}/permissions`, { method: "PUT", body: { permissionCodes: codes } })
      toast.success(t.roles.privilegesSaved)
      // If you hold this role yourself, your own menus and access update straight away.
      void refresh()
      reloadRole()
    } catch (err) {
      handleFormError(err)
    }
  }

  const remove = () =>
    setConfirm({
      title: t.roles.deleteTitle(r.name),
      description: t.roles.cannotUndo,
      confirmLabel: t.roles.deleteRole,
      destructive: true,
      onConfirm: async () => {
        try {
          await api(`/roles/${r.id}`, { method: "DELETE" })
          toast.success(t.roles.deleted)
          router.replace("/admin/roles")
        } catch (err) {
          handleFormError(err)
        }
      },
    })

  const descriptions = useMemo(() => new Map((catalog.data ?? []).map((p) => [p.code as string, p.description])), [catalog.data])

  return (
    <>
      <Link href="/admin/roles" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {t.roles.allRoles}
      </Link>
      <PageHeader
        title={r.name}
        description={t.roles.summary(userCount, r.permissionCodes.length)}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm" title={t.roles.signUpTitle}>
              <Switch checked={r.selfRegistration} onCheckedChange={toggleSignup} aria-label={t.roles.openForSignUp} />
              {t.roles.openForSignUp}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={r.isActive} onCheckedChange={toggleActive} aria-label={t.roles.roleActive} />
              <StatusBadge active={r.isActive} />
            </label>
            <Button
              variant="outline"
              disabled={userCount > 0}
              title={userCount > 0 ? t.roles.removeFirst : undefined}
              onClick={remove}
            >
              <Trash2 /> {t.roles.delete}
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>{t.roles.details}</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="name">{t.common.name}</FieldLabel>
              <Input id="name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="description">{t.common.description}</FieldLabel>
              <Textarea id="description" rows={2} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div>
              <Button onClick={saveDetails} disabled={savingDetails || !name.trim()}>
                {savingDetails && <Loader2 className="animate-spin" aria-hidden />}
                {t.roles.saveDetails}
              </Button>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.roles.colPrivileges}</CardTitle>
          <CardDescription>{t.roles.privilegesText}</CardDescription>
        </CardHeader>
        <CardContent>
          {catalog.error ? (
            <ErrorState message={catalog.error.message} onRetry={catalog.reload} />
          ) : !catalog.data ? (
            <TableSkeleton rows={6} />
          ) : (
            <PrivilegeEditor saved={r.permissionCodes} descriptions={descriptions} canEdit={canEditPermissions} held={held} onSave={savePermissions} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.roles.holders}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {users.error ? (
            <ErrorState message={users.error.message} onRetry={users.reload} />
          ) : !users.data ? (
            <TableSkeleton rows={3} />
          ) : users.data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.roles.noHolders}</p>
          ) : (
            <>
              <Table data-stack>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.people.colName}</TableHead>
                    <TableHead>{t.people.colDepartment}</TableHead>
                    <TableHead>{t.common.status}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.data.items.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>
                        <div className="font-medium">{u.fullName}</div>
                        <div className="text-xs text-muted-foreground">{u.email}</div>
                      </TableCell>
                      <TableCell data-label={t.people.colDepartment}>{u.department ? localized(u.department.name, u.department.nameI18n) : "—"}</TableCell>
                      <TableCell data-label={t.common.status}>
                        <StatusBadge active={u.status === "ACTIVE"} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination page={users.data.page} pageSize={users.data.pageSize} total={users.data.total} onPage={setUsersPage} />
            </>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
    </>
  )
}

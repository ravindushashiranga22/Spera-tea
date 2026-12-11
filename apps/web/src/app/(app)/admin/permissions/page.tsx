"use client"

import type { PermissionCode } from "@spera-tea/shared"
import { ExternalLink, Loader2, MoreVertical, Pencil, Search, UserCog } from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { useAuth } from "@/components/auth/auth-provider"
import { PrivilegeAccessDialog } from "@/components/admin/privilege-access-dialog"
import { PrivilegeEditor } from "@/components/admin/privilege-editor"
import { ALL_TAB, AreaTabs, CountBadge, PrivilegeCell, StatusPill } from "@/components/admin/privilege-ui"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import { PRIVILEGE_SECTIONS, privilegeDescription, privilegeTitle, sectionOf, sectionTitle } from "@/lib/privileges"
import type { Paginated, PermissionInfo, Role } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useT } from "@/i18n/provider"


export default function PermissionsPage() {
  return (
    <PermissionGate anyOf={["MANAGE_ROLES", "MANAGE_PERMISSIONS"]}>
      <Permissions />
    </PermissionGate>
  )
}

function Permissions() {
  const { can, me, refresh } = useAuth()
  const t = useT()
  const canEdit = can("MANAGE_PERMISSIONS")
  const canSeeRoles = can("MANAGE_ROLES")
  const list = useApi<PermissionInfo[]>("/permissions")
  const rolesApi = useApi<Paginated<Role>>(canSeeRoles ? "/roles?pageSize=100" : null)
  const roles = useMemo(() => rolesApi.data?.items ?? [], [rolesApi.data])
  const held = useMemo(() => new Set<string>(me?.permissions ?? []), [me])
  const descriptions = useMemo(() => new Map((list.data ?? []).map((p) => [p.code as string, p.description])), [list.data])
  const [view, setView] = useState<"role" | "privilege">(canSeeRoles ? "role" : "privilege")
  const [roleId, setRoleId] = useState<string>("")
  const role = roles.find((r) => r.id === roleId) ?? roles[0]
  const [access, setAccess] = useState<PermissionInfo | null>(null)
  const rolesWith = (code: string) => roles.filter((r) => r.permissionCodes.includes(code as PermissionCode))

  const saveRole = async (codes: PermissionCode[]) => {
    if (!role) return
    try {
      await api(`/roles/${role.id}/permissions`, { method: "PUT", body: { permissionCodes: codes } })
      toast.success(t.access.savedFor(role.name))
      void refresh()
      rolesApi.reload()
    } catch (err) {
      handleFormError(err)
    }
  }
  const [editing, setEditing] = useState<PermissionInfo | null>(null)
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(ALL_TAB)
  const [query, setQuery] = useState("")

  const save = async () => {
    if (!editing) return
    setBusy(true)
    try {
      await api(`/permissions/${editing.code}`, { method: "PATCH", body: { description: text } })
      toast.success(t.access.descriptionSaved)
      setEditing(null)
      list.reload()
    } catch (err) {
      handleFormError(err)
    } finally {
      setBusy(false)
    }
  }

  const section = PRIVILEGE_SECTIONS.find((sec) => sec.id === tab)
  const q = query.trim().toLowerCase()
  const all = list.data ?? []
  const inTab = section ? all.filter((p) => section.codes.includes(p.code)) : all
  const shown = inTab.filter(
    (p) => !q || privilegeTitle(t, p.code).toLowerCase().includes(q) || (privilegeDescription(t, p.code, p.description) ?? "").toLowerCase().includes(q),
  )
  const counts: Record<string, string> = { [ALL_TAB]: String(all.length) }
  for (const sec of PRIVILEGE_SECTIONS) counts[sec.id] = String(sec.codes.length)

  return (
    <>
      <PageHeader
        title={t.access.title}
        description={t.access.text}
      />
      {canSeeRoles && (
        <div role="tablist" aria-label={t.access.view} className="mb-4 flex w-fit gap-1 rounded-lg border bg-muted/40 p-1">
          {([
            ["role", t.access.byRole, UserCog],
            ["privilege", t.access.byPrivilege, Search],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => setView(id)}
              className={cn(
                "flex min-h-11 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors sm:min-h-0 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                view === id ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden /> {label}
            </button>
          ))}
        </div>
      )}
      {list.error || rolesApi.error ? (
        <ErrorState message={(list.error ?? rolesApi.error)!.message} onRetry={() => (list.reload(), rolesApi.reload())} />
      ) : !list.data || (canSeeRoles && !rolesApi.data) ? (
        <TableSkeleton rows={8} />
      ) : view === "role" && role ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center">
            <div className="flex flex-1 flex-col gap-1">
              <span className="text-sm font-medium" id="role-pick-label">
                {t.access.role}
              </span>
              <span className="text-xs text-muted-foreground">
                {t.access.roleHolders(role.userCount ?? 0, !role.isActive)}
              </span>
            </div>
            <Select value={role.id} onValueChange={setRoleId}>
              <SelectTrigger className="w-full sm:w-64" aria-labelledby="role-pick-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {t.access.roleOption(r.name, r.permissionCodes.length, !r.isActive)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" asChild>
              <Link href={`/admin/roles/${role.id}`}>
                <ExternalLink aria-hidden /> {t.access.roleDetails}
              </Link>
            </Button>
          </div>
          <PrivilegeEditor
            key={`${role.id}:${role.updatedAt}`}
            saved={role.permissionCodes}
            descriptions={descriptions}
            canEdit={canEdit}
            held={held}
            onSave={saveRole}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <AreaTabs value={tab} onChange={setTab} counts={counts} />
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-2">
                <h2 className="font-medium">{section ? sectionTitle(t, section) : t.access.allPrivileges}</h2>
                <CountBadge>{inTab.length}</CountBadge>
              </div>
              <div className="relative">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  aria-label={t.access.search}
                  placeholder={t.access.search}
                  className="w-full pl-8 sm:w-56"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
            <Table data-stack>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t.access.privilege}</TableHead>
                  {!section && <TableHead className="hidden md:table-cell">{t.access.area}</TableHead>}
                  {canSeeRoles && <TableHead>{t.access.rolesWithAccess}</TableHead>}
                  {canEdit && <TableHead className="w-16 pr-4 text-right">{t.access.action}</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      {t.access.noMatch(query)}
                    </TableCell>
                  </TableRow>
                ) : (
                  shown.map((p) => (
                    <TableRow key={p.code}>
                      <TableCell className="pl-4">
                        <PrivilegeCell code={p.code} description={p.description} />
                      </TableCell>
                      {!section && <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{sectionOf(p.code) && sectionTitle(t, sectionOf(p.code)!)}</TableCell>}
                      {canSeeRoles && (
                        <TableCell data-label={t.access.rolesWithAccess}>
                          <RoleChips roles={rolesWith(p.code)} onOpen={canEdit ? () => setAccess(p) : undefined} />
                        </TableCell>
                      )}
                      {canEdit && (
                        <TableCell className="pr-4 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="outline" size="icon-sm" aria-label={t.access.actionsFor(privilegeTitle(t, p.code))}>
                                <MoreVertical />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {canSeeRoles && (
                                <>
                                  <DropdownMenuItem onSelect={() => setAccess(p)}>
                                    <UserCog /> {t.access.manageAccess}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                </>
                              )}
                              <DropdownMenuItem
                                onSelect={() => {
                                  setEditing(p)
                                  setText(p.description)
                                }}
                              >
                                <Pencil /> {t.access.editDescription}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
      {access && (
        <PrivilegeAccessDialog
          key={access.code}
          code={access.code}
          description={access.description}
          roles={roles}
          canGrant={canEdit && held.has(access.code)}
          onClose={() => setAccess(null)}
          onSaved={() => {
            setAccess(null)
            void refresh()
            rolesApi.reload()
          }}
        />
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing && privilegeTitle(t, editing.code)}</DialogTitle>
            <DialogDescription>{t.access.descriptionOnly}</DialogDescription>
          </DialogHeader>
          <Textarea aria-label={t.common.description} rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)} disabled={busy}>
              {t.common.cancel}
            </Button>
            <Button onClick={save} disabled={busy || !text.trim()}>
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Up to three role names, then "+N more". Clicking opens "Manage access" when allowed. */
function RoleChips({ roles, onOpen }: { roles: readonly Role[]; onOpen?: (() => void) | undefined }) {
  const t = useT()
  const content =
    roles.length === 0 ? (
      <StatusPill tone="grey">{t.access.noRoleYet}</StatusPill>
    ) : (
      <span className="flex flex-wrap items-center gap-1">
        {roles.slice(0, 3).map((r) => (
          <StatusPill key={r.id} tone="green">
            {r.name}
          </StatusPill>
        ))}
        {roles.length > 3 && <span className="text-xs text-muted-foreground">{t.access.more(roles.length - 3)}</span>}
      </span>
    )
  if (!onOpen) return content
  return (
    <button type="button" onClick={onOpen} className="rounded-md text-left outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={t.access.manageAccessCount(roles.length)}>
      {content}
    </button>
  )
}

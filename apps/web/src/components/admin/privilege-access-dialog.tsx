"use client"

import type { PermissionCode } from "@spera-tea/shared"
import { Loader2, Lock, Search } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { PrivilegeCell, StatusPill } from "@/components/admin/privilege-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { ApiError, api } from "@/lib/api"
import { privilegeTitle } from "@/lib/privileges"
import type { Role } from "@/lib/types"
import { cn } from "@/lib/utils"
import { apiErrorMessage } from "@/i18n/translate"
import { useT } from "@/i18n/provider"

/**
 * "Who has this privilege?" One switch per role. Saving sends each changed role's new privilege list to the
 * same endpoint the role editor uses, so the server applies its usual checks role by role.
 */
export function PrivilegeAccessDialog({
  code,
  description,
  roles,
  canGrant,
  onClose,
  onSaved,
}: {
  code: PermissionCode | null
  description?: string | undefined
  roles: readonly Role[]
  /** The signed-in person holds this privilege (they can only hand out what they hold). */
  canGrant: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const initial = new Set(code ? roles.filter((r) => r.permissionCodes.includes(code)).map((r) => r.id) : [])
  const [draft, setDraft] = useState<Set<string>>(initial)
  const [query, setQuery] = useState("")
  const [saving, setSaving] = useState(false)
  const t = useT()

  if (!code) return null
  const changed = roles.filter((r) => draft.has(r.id) !== initial.has(r.id))
  const people = changed.reduce((n, r) => n + (r.userCount ?? 0), 0)
  const q = query.trim().toLowerCase()
  const shown = roles.filter((r) => !q || r.name.toLowerCase().includes(q))

  const save = async () => {
    setSaving(true)
    let done = 0
    try {
      for (const r of changed) {
        const next = draft.has(r.id) ? [...r.permissionCodes, code] : r.permissionCodes.filter((c) => c !== code)
        await api(`/roles/${r.id}/permissions`, { method: "PUT", body: { permissionCodes: next } })
        done++
      }
      toast.success(t.access.accessUpdated(done))
      onSaved()
    } catch (err) {
      const failed = changed[done]
      toast.error(`${failed ? `“${failed.name}”: ` : ""}${err instanceof ApiError ? apiErrorMessage(t, err) : t.access.couldNotSave}`, {
        description: done ? t.access.othersUpdated(done) : undefined,
      })
      if (done) onSaved()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.access.manageAccess}</DialogTitle>
          <DialogDescription>{t.access.manageAccessText}</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border p-3">
          <PrivilegeCell code={code} description={description} />
        </div>
        {!canGrant && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Lock className="size-3" aria-hidden /> {t.access.cannotGrant(privilegeTitle(t, code))}
          </p>
        )}
        <div className="relative">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label={t.access.searchRoles} placeholder={t.access.searchRoles} className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border">
          {shown.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">{t.access.noRolesMatch}</li>}
          {shown.map((r) => {
            const on = draft.has(r.id)
            const diff = on !== initial.has(r.id)
            return (
              <li key={r.id} className={cn("flex items-center gap-3 px-3 py-2.5", diff && "bg-muted/40")}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {r.name}
                    {!r.isActive && <StatusPill tone="grey">{t.common.inactive}</StatusPill>}
                    {diff && <StatusPill tone={on ? "amber" : "red"}>{on ? t.access.willAdd : t.access.willRemove}</StatusPill>}
                  </p>
                  <p className="text-xs text-muted-foreground">{t.access.employeesCount(r.userCount ?? 0)}</p>
                </div>
                <Switch
                  aria-label={t.access.hasPrivilege(r.name)}
                  checked={on}
                  disabled={!canGrant || saving}
                  onCheckedChange={(v) =>
                    setDraft((prev) => {
                      const next = new Set(prev)
                      if (v) next.add(r.id)
                      else next.delete(r.id)
                      return next
                    })
                  }
                />
              </li>
            )
          })}
        </ul>
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground" role="status">
            {changed.length ? t.access.changeSummary(changed.length, people) : t.access.noChanges}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={saving}>
              {t.common.cancel}
            </Button>
            <Button onClick={save} disabled={!changed.length || saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              {t.access.saveAccess}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

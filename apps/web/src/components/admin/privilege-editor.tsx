"use client"

import type { PermissionCode } from "@spera-tea/shared"
import { ChevronDown, Loader2, Lock, Search, Sparkles } from "lucide-react"
import { useMemo, useState } from "react"
import { ALL_TAB, AreaTabs, CountBadge, PrivilegeCell, StatusPill } from "@/components/admin/privilege-ui"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  ALL_SECTION_CODES,
  PRIVILEGE_PRESETS,
  PRIVILEGE_SECTIONS,
  applyWithin,
  presetText,
  privilegeChanges,
  privilegeDescription,
  privilegeTitle,
  sectionOf,
  sectionTitle,
} from "@/lib/privileges"
import { cn } from "@/lib/utils"
import { useT } from "@/i18n/provider"

/**
 * Role privilege editor. Shows plain-English titles only; the internal codes are used for state and the
 * API call, never rendered. The server re-checks every change (grant ceiling, last administrator), so the
 * locks here are guidance, not the security boundary.
 */
export function PrivilegeEditor({
  saved,
  descriptions,
  canEdit,
  held,
  onSave,
}: {
  saved: readonly PermissionCode[]
  /** Admin-editable descriptions from the catalog, by code. */
  descriptions: ReadonlyMap<string, string>
  canEdit: boolean
  /** Privileges the signed-in person holds: only those can be added or removed. */
  held: ReadonlySet<string>
  onSave: (codes: PermissionCode[]) => Promise<void>
}) {
  const t = useT()
  const [draft, setDraft] = useState<Set<string>>(() => new Set(saved))
  const [query, setQuery] = useState("")
  const [tab, setTab] = useState(ALL_TAB)
  const [saving, setSaving] = useState(false)

  const editable = (code: string) => canEdit && held.has(code)
  const { added, removed } = privilegeChanges(saved, draft)
  const dirty = added.length + removed.length > 0
  const savedSet = useMemo(() => new Set<string>(saved), [saved])

  const q = query.trim().toLowerCase()
  const matches = (code: string) =>
    !q || privilegeTitle(t, code).toLowerCase().includes(q) || (privilegeDescription(t, code, descriptions.get(code)) ?? "").toLowerCase().includes(q)

  const toggle = (code: string, on: boolean) =>
    setDraft((prev) => {
      const next = new Set(prev)
      if (on) next.add(code)
      else next.delete(code)
      return next
    })

  const applyPreset = (codes: readonly string[]) => setDraft((prev) => applyWithin(prev, codes, ALL_SECTION_CODES, editable))
  const setSection = (codes: readonly string[], on: boolean) => setDraft((prev) => applyWithin(prev, on ? codes : [], codes, editable))

  const save = async () => {
    setSaving(true)
    try {
      await onSave([...draft] as PermissionCode[])
    } finally {
      setSaving(false)
    }
  }

  const lockedCount = canEdit ? ALL_SECTION_CODES.filter((c) => !held.has(c)).length : 0
  const section = PRIVILEGE_SECTIONS.find((sec) => sec.id === tab)
  const inTab = section ? section.codes : ALL_SECTION_CODES
  const shown = inTab.filter(matches)
  const counts: Record<string, string> = { [ALL_TAB]: `${draft.size}/${ALL_SECTION_CODES.length}` }
  for (const sec of PRIVILEGE_SECTIONS) counts[sec.id] = `${sec.codes.filter((c) => draft.has(c)).length}/${sec.codes.length}`

  const status = (code: string) => {
    const on = draft.has(code)
    if (on !== savedSet.has(code)) return on ? <StatusPill tone="amber">{t.access.willAdd}</StatusPill> : <StatusPill tone="red">{t.access.willRemove}</StatusPill>
    return on ? <StatusPill tone="green">{t.access.enabled}</StatusPill> : <StatusPill tone="grey">{t.access.off}</StatusPill>
  }

  return (
    <div className="flex flex-col gap-4">
      <AreaTabs value={tab} onChange={setTab} counts={counts} />

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-col gap-3 border-b px-4 py-3 lg:flex-row lg:items-center">
          <div className="flex flex-1 items-center gap-2">
            <h3 className="font-medium">{section ? sectionTitle(t, section) : t.access.allPrivileges}</h3>
            <CountBadge>
              {t.access.ofOn(inTab.filter((c) => draft.has(c)).length, inTab.length)}
            </CountBadge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label={t.access.search}
                placeholder={t.access.search}
                className="w-56 pl-8"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {section && section.codes.some(editable) && (
              <>
                <Button size="sm" variant="outline" onClick={() => setSection(section.codes, true)} disabled={section.codes.every((c) => !editable(c) || draft.has(c))}>
                  {t.access.enableAll}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSection(section.codes, false)} disabled={section.codes.every((c) => !editable(c) || !draft.has(c))}>
                  {t.access.clear}
                </Button>
              </>
            )}
            {canEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm">
                    <Sparkles aria-hidden /> {t.access.applyPreset} <ChevronDown aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72">
                  <DropdownMenuLabel>{t.access.startFromPreset}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {PRIVILEGE_PRESETS.map((p) => (
                    <DropdownMenuItem key={p.id} onSelect={() => applyPreset(p.codes)} className="flex-col items-start gap-0.5">
                      <span className="font-medium">{presetText(t, p).title}</span>
                      <span className="text-xs text-muted-foreground">{presetText(t, p).description}</span>
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">{t.access.presetHint}</p>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {(!canEdit || lockedCount > 0) && (
          <p className="flex items-center gap-2 border-b bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
            <Lock className="size-3" aria-hidden />
            {!canEdit
              ? t.access.readOnly(privilegeTitle(t, "MANAGE_PERMISSIONS"))
              : t.access.lockedHint(lockedCount)}
          </p>
        )}

        <Table data-stack>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t.access.privilege}</TableHead>
              {!section && <TableHead className="hidden md:table-cell">{t.access.area}</TableHead>}
              <TableHead>{t.common.status}</TableHead>
              <TableHead className="pr-4 text-right">{t.access.access}</TableHead>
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
              shown.map((code) => {
                const on = draft.has(code)
                const locked = !editable(code)
                const changed = on !== savedSet.has(code)
                return (
                  <TableRow key={code} className={cn(changed && "bg-muted/40", locked && "opacity-70")}>
                    <TableCell className="pl-4">
                      <PrivilegeCell code={code} description={descriptions.get(code)} />
                    </TableCell>
                    {!section && <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{sectionOf(code) && sectionTitle(t, sectionOf(code)!)}</TableCell>}
                    <TableCell data-label={t.common.status}>
                      <span className="flex items-center gap-1.5">
                        {status(code)}
                        {locked && canEdit && <Lock className="size-3 text-muted-foreground" aria-label={t.access.notHeld} />}
                      </span>
                    </TableCell>
                    <TableCell data-label={t.access.access} className="pr-4 text-right">
                      <Switch checked={on} disabled={locked} aria-label={privilegeTitle(t, code)} onCheckedChange={(v) => toggle(code, v)} />
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {canEdit && (
        <div
          className={cn(
            "bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-background px-4 py-3",
            // Pinned to the bottom only while there is something to save, so it never covers the list for nothing.
            dirty ? "sticky shadow-lg" : "sm:sticky",
          )}
        >
          <span className="w-full text-sm sm:w-auto sm:flex-1" role="status">
            {dirty ? (
              <>
                <span className="font-medium">{t.access.unsaved}</span>{" "}
                <span className="text-emerald-600 dark:text-emerald-400">{t.common.added(added.length)}</span>
                {" · "}
                <span className="text-destructive">{t.common.removed(removed.length)}</span>
              </>
            ) : (
              <span className="text-muted-foreground">{t.access.noUnsaved}</span>
            )}
          </span>
          <Button variant="outline" className="flex-1 sm:flex-none" disabled={!dirty || saving} onClick={() => setDraft(new Set(saved))}>
            {t.access.discard}
          </Button>
          <Button className="flex-1 sm:flex-none" disabled={!dirty || saving} onClick={save}>
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            {t.access.saveChanges}
          </Button>
        </div>
      )}
    </div>
  )
}

"use client"

import type { PermissionCode } from "@spera-tea/shared"
import {
  Ban,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardList,
  Coffee,
  CupSoda,
  History,
  KeyRound,
  ListChecks,
  type LucideIcon,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react"
import { PRIVILEGE_SECTIONS, privilegeDescription, privilegeTitle, sectionTitle } from "@/lib/privileges"
import { cn } from "@/lib/utils"
import { useT } from "@/i18n/provider"

/** An icon per privilege, so rows are recognisable at a glance (display only). */
const ICONS: Record<PermissionCode, LucideIcon> = {
  CREATE_TEA_REQUEST: CupSoda,
  VIEW_OWN_REQUESTS: History,
  CANCEL_OWN_REQUEST: XCircle,
  VIEW_ALL_REQUESTS: ListChecks,
  MANAGE_TEA_REQUESTS: ClipboardList,
  ACCEPT_TEA_REQUEST: CheckCircle2,
  REJECT_TEA_REQUEST: Ban,
  UPDATE_REQUEST_STATUS: RefreshCw,
  MANAGE_EMPLOYEES: Users,
  MANAGE_ROLES: ShieldCheck,
  MANAGE_PERMISSIONS: KeyRound,
  VIEW_AUDIT_LOGS: ScrollText,
  MANAGE_DEPARTMENTS: Building2,
  MANAGE_TEA_MENU: Coffee,
  VIEW_REPORTS: BarChart3,
  MANAGE_SYSTEM_SETTINGS: Settings,
}

/** Icon tile + title + description underneath: the first column of every privilege table. */
export function PrivilegeCell({ code, description }: { code: PermissionCode; description?: string | undefined }) {
  const Icon = ICONS[code] ?? KeyRound
  const t = useT()
  const text = privilegeDescription(t, code, description)
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground" aria-hidden>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{privilegeTitle(t, code)}</span>
        {text && <span className="block text-xs whitespace-normal text-muted-foreground">{text}</span>}
      </span>
    </div>
  )
}

type Tone = "green" | "grey" | "amber" | "red"
const TONES: Record<Tone, string> = {
  green: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  grey: "border-border bg-muted/50 text-muted-foreground",
  amber: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  red: "border-destructive/40 bg-destructive/10 text-destructive",
}

/** Small outlined status pill ("Enabled", "Off", "Locked" …). */
export function StatusPill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONES[tone])}>{children}</span>
}

/** Count badge next to a heading ("5 of 16"). */
export function CountBadge({ children }: { children: React.ReactNode }) {
  return <span className="rounded-md border bg-muted/50 px-1.5 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">{children}</span>
}

export const ALL_TAB = "all"

/** Pill tabs: "All" plus one per area, each with a small count. */
export function AreaTabs({
  value,
  onChange,
  counts,
  label,
}: {
  value: string
  onChange: (v: string) => void
  /** Text shown in each tab's badge, by tab id. */
  counts: Record<string, string>
  label?: string
}) {
  const tr = useT()
  const tabs = [{ id: ALL_TAB, title: tr.access.all }, ...PRIVILEGE_SECTIONS.map((s) => ({ id: s.id, title: sectionTitle(tr, s) }))]
  return (
    <div role="tablist" aria-label={label ?? tr.access.areas} className="flex w-full max-w-full gap-1 overflow-x-auto rounded-lg border bg-muted/40 p-1 sm:w-fit">
      {tabs.map((t) => {
        const active = t.id === value
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors sm:min-h-0 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              active ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.title}
            {counts[t.id] && <span className="text-xs text-muted-foreground tabular-nums">{counts[t.id]}</span>}
          </button>
        )
      })}
    </div>
  )
}

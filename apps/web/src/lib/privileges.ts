import { PERMISSION_CATALOG, type PermissionCode, permissionTitle } from "@spera-tea/shared"
import type { Dictionary } from "@/i18n/dictionaries"

/**
 * Display layer for privileges. The internal codes (PermissionCode) only travel in API calls and are
 * checked by the server; everything people see comes from titles, sections and presets defined here.
 */

export interface PrivilegeSection {
  id: string
  title: string
  description: string
  codes: readonly PermissionCode[]
}

export const PRIVILEGE_SECTIONS: readonly PrivilegeSection[] = [
  {
    id: "requests",
    title: "Tea requests",
    description: "Ordering tea and following requests.",
    codes: ["CREATE_TEA_REQUEST", "VIEW_OWN_REQUESTS", "CANCEL_OWN_REQUEST", "VIEW_ALL_REQUESTS"],
  },
  {
    id: "queue",
    title: "Tea shop queue",
    description: "Running the tea shop: taking and preparing orders.",
    codes: ["MANAGE_TEA_REQUESTS", "ACCEPT_TEA_REQUEST", "REJECT_TEA_REQUEST", "UPDATE_REQUEST_STATUS"],
  },
  {
    id: "people",
    title: "People & access",
    description: "Accounts, roles and who can do what.",
    codes: ["MANAGE_EMPLOYEES", "MANAGE_ROLES", "MANAGE_PERMISSIONS", "VIEW_AUDIT_LOGS"],
  },
  {
    id: "organisation",
    title: "Departments & settings",
    description: "Departments, the tea menu, reports and system settings.",
    codes: ["MANAGE_DEPARTMENTS", "MANAGE_TEA_MENU", "VIEW_REPORTS", "MANAGE_SYSTEM_SETTINGS"],
  },
]

export const sectionOf = (code: string): PrivilegeSection | undefined => PRIVILEGE_SECTIONS.find((s) => s.codes.includes(code as PermissionCode))

export { permissionTitle }

const defaultDescription: ReadonlyMap<string, string> = new Map(PERMISSION_CATALOG.map((p) => [p.code, p.description]))

/** A privilege's title in the current language. */
export const privilegeTitle = (t: Dictionary, code: string): string =>
  t.access.privileges[code as PermissionCode]?.title ?? t.access.unknownPrivilege

/**
 * A privilege's description in the current language. Administrators can rewrite descriptions; a rewritten
 * one is shown as written, the built-in one is shown translated.
 */
export function privilegeDescription(t: Dictionary, code: string, stored?: string): string | undefined {
  if (stored !== undefined && stored !== defaultDescription.get(code)) return stored
  return t.access.privileges[code as PermissionCode]?.description ?? stored
}

export const sectionTitle = (t: Dictionary, s: PrivilegeSection) => t.access.sections[s.id]?.title ?? s.title
export const presetText = (t: Dictionary, p: PrivilegePreset) => t.access.presets[p.id] ?? p

export interface PrivilegePreset {
  id: string
  title: string
  description: string
  codes: readonly PermissionCode[]
}

const EMPLOYEE: PermissionCode[] = ["CREATE_TEA_REQUEST", "VIEW_OWN_REQUESTS", "CANCEL_OWN_REQUEST"]

/** Starting points only: applying one changes the selection, nothing is saved until "Save changes". */
export const PRIVILEGE_PRESETS: readonly PrivilegePreset[] = [
  { id: "employee", title: "Standard employee", description: "Order tea and follow own requests.", codes: EMPLOYEE },
  {
    id: "tea-shop",
    title: "Tea shop staff",
    description: "Run the tea shop queue.",
    codes: ["VIEW_ALL_REQUESTS", "MANAGE_TEA_REQUESTS", "ACCEPT_TEA_REQUEST", "REJECT_TEA_REQUEST", "UPDATE_REQUEST_STATUS"],
  },
  {
    id: "hr-ops",
    title: "HR / operations",
    description: "Order tea, manage people and departments, see reports.",
    codes: [...EMPLOYEE, "MANAGE_EMPLOYEES", "MANAGE_DEPARTMENTS", "VIEW_REPORTS", "VIEW_AUDIT_LOGS"],
  },
  { id: "full", title: "Full access", description: "Every privilege.", codes: PERMISSION_CATALOG.map((p) => p.code) },
]

/** Every catalog code appears in exactly one section (checked by tests). */
export const ALL_SECTION_CODES = PRIVILEGE_SECTIONS.flatMap((s) => s.codes)

/** Added / removed compared with what is saved. */
export function privilegeChanges(saved: Iterable<string>, draft: ReadonlySet<string>) {
  const before = new Set(saved)
  return {
    added: [...draft].filter((c) => !before.has(c)),
    removed: [...before].filter((c) => !draft.has(c)),
  }
}

/** Applies a set of wanted codes, but only changes the ones the editor may change (the grant ceiling). */
export function applyWithin(current: ReadonlySet<string>, wanted: Iterable<string>, scope: readonly string[], editable: (code: string) => boolean): Set<string> {
  const want = new Set(wanted)
  const next = new Set(current)
  for (const code of scope) {
    if (!editable(code)) continue
    if (want.has(code)) next.add(code)
    else next.delete(code)
  }
  return next
}

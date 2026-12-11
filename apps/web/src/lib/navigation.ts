import type { PermissionCode } from "@spera-tea/shared"

export interface NavItem {
  href: string
  label: string
  /** Shown when the user holds ANY of these. Navigation is convenience only; the API enforces access. */
  anyOf: PermissionCode[]
  /** Also required (all of them), on top of `anyOf`. */
  allOf?: PermissionCode[]
  section: "main" | "admin"
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "My tea", anyOf: ["CREATE_TEA_REQUEST", "VIEW_OWN_REQUESTS"], section: "main" },
  { href: "/requests", label: "My requests", anyOf: ["VIEW_OWN_REQUESTS"], section: "main" },
  { href: "/tea-shop", label: "Tea shop", anyOf: ["MANAGE_TEA_REQUESTS"], section: "main" },
  { href: "/tea-shop/history", label: "Request history", anyOf: ["VIEW_ALL_REQUESTS"], section: "main" },
  { href: "/admin", label: "Overview", anyOf: ["VIEW_REPORTS"], section: "admin" },
  { href: "/admin/reports", label: "Reports", anyOf: ["VIEW_REPORTS"], section: "admin" },
  // Admin monitoring; tea makers use their own Request history instead.
  { href: "/admin/requests", label: "All requests", anyOf: ["VIEW_ALL_REQUESTS"], allOf: ["VIEW_REPORTS"], section: "admin" },
  { href: "/admin/employees", label: "Employees", anyOf: ["MANAGE_EMPLOYEES"], section: "admin" },
  { href: "/admin/roles", label: "Roles", anyOf: ["MANAGE_ROLES", "MANAGE_PERMISSIONS"], section: "admin" },
  { href: "/admin/permissions", label: "Privileges", anyOf: ["MANAGE_ROLES", "MANAGE_PERMISSIONS"], section: "admin" },
  { href: "/admin/departments", label: "Departments", anyOf: ["MANAGE_DEPARTMENTS"], section: "admin" },
  { href: "/admin/menu", label: "Tea menu", anyOf: ["MANAGE_TEA_MENU"], section: "admin" },
  { href: "/admin/settings", label: "Settings", anyOf: ["MANAGE_SYSTEM_SETTINGS"], section: "admin" },
  { href: "/admin/audit", label: "Audit log", anyOf: ["VIEW_AUDIT_LOGS"], section: "admin" },
]

export function visibleNav(permissions: readonly string[]): NavItem[] {
  const held = new Set(permissions)
  return NAV_ITEMS.filter((item) => item.anyOf.some((p) => held.has(p)) && (item.allOf ?? []).every((p) => held.has(p)))
}

/** Where to land after sign-in: the first area the user can use, in priority order. */
export function homePath(permissions: readonly string[]): string {
  return visibleNav(permissions)[0]?.href ?? "/no-access"
}

/** Only same-site relative paths are accepted as a post-login destination (no open redirects). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null
  if (next.startsWith("/login")) return null
  return next
}

/** The most specific nav entry for a path (so /tea-shop/history highlights History, not Tea shop). */
export function activeHref(pathname: string, items: readonly NavItem[]): string | undefined {
  return items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href
}

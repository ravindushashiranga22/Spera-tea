import { isPermissionCode } from "@spera-tea/shared"
import { type Dictionary, dictionaries } from "@/i18n/dictionaries"
import { privilegeTitle } from "@/lib/privileges"

/** "EMPLOYEE_ROLES_CHANGED" → "Employee roles changed". */
export function actionLabel(action: string, t: Dictionary = dictionaries.en): string {
  const known = t.audit.actions[action]
  if (known) return known
  const words = action.toLowerCase().split("_")
  return words.map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(" ")
}

const show = (v: unknown, t: Dictionary): string => {
  if (v === null || v === undefined || v === "") return "—"
  if (Array.isArray(v)) return v.length ? v.map((x) => show(x, t)).join(", ") : t.audit.none
  if (typeof v === "object") return JSON.stringify(v)
  // Privilege codes are internal: show their plain-English title.
  if (isPermissionCode(v)) return privilegeTitle(t, v)
  return String(v)
}

/** A target id worth showing: privilege codes become their titles. */
export const targetLabel = (targetType: string | undefined, targetId: string | undefined, t: Dictionary = dictionaries.en): string | undefined =>
  targetType === "permission" && targetId ? privilegeTitle(t, targetId) : targetId

/** One short line per changed field: "maxOpenRequestsPerUser: 2 → 1". Other shapes are listed as key: value. */
export function changeLines(changes: Record<string, unknown> | undefined, t: Dictionary = dictionaries.en): string[] {
  if (!changes) return []
  return Object.entries(changes).map(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value) && "from" in value && "to" in value) {
      const { from, to } = value as { from: unknown; to: unknown }
      return `${key}: ${show(from, t)} → ${show(to, t)}`
    }
    return `${key}: ${show(value, t)}`
  })
}

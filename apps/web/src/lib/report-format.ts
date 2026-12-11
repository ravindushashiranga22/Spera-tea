import { dayMonth, shortMonth } from "@/i18n/dates"
import { type Dictionary, dictionaries } from "@/i18n/dictionaries"
/** "45 s", "3 min", "1 h 05 min". */
export function formatDuration(seconds: number | null | undefined, t: Dictionary = dictionaries.en): string {
  if (seconds === null || seconds === undefined) return "—"
  if (seconds < 60) return t.time.seconds(Math.round(seconds))
  const mins = Math.round(seconds / 60)
  if (mins < 60) return t.time.minutes(mins)
  return t.time.hoursMinutes(Math.floor(mins / 60), String(mins % 60).padStart(2, "0"))
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** Label for a report period key: "5 Jan", "W02 2026", "Jan 2026" (`short`: "W02", "Jan ’26" for chart axes). */
export function periodLabel(period: string, short = false, locale = "en-GB"): string {
  const english = locale.startsWith("en")
  const month = (y: string, mo: string) => (english ? MONTHS[Number(mo) - 1]! : shortMonth(new Date(Number(y), Number(mo) - 1, 1), locale))
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(period)
  if (m) return english ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : dayMonth(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), locale)
  m = /^(\d{4})-W(\d{2})$/.exec(period)
  if (m) return short ? `W${m[2]}` : `W${m[2]} ${m[1]}`
  m = /^(\d{4})-(\d{2})$/.exec(period)
  if (m) return short ? `${month(m[1]!, m[2]!)} ’${m[1]!.slice(2)}` : `${month(m[1]!, m[2]!)} ${m[1]}`
  return period
}

/** A cell that a spreadsheet would treat as a formula is prefixed with ' (CSV injection). */
function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n")
}

export function downloadCsv(filename: string, header: string[], rows: unknown[][]) {
  const blob = new Blob([`﻿${toCsv(header, rows)}`], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Local calendar helpers for report periods (weeks start on Monday). */
export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}
export function startOfLocalWeek(d: Date): Date {
  const day = (d.getDay() + 6) % 7
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day)
}
export function startOfLocalMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

/**
 * Locale-aware dates that still work where the browser lacks Sinhala date data (some embedded browsers ship
 * reduced locale data): then month names come from this table and numbers are formatted by hand.
 */
const SI_MONTHS = ["ජනවාරි", "පෙබරවාරි", "මාර්තු", "අප්‍රේල්", "මැයි", "ජූනි", "ජූලි", "අගෝස්තු", "සැප්තැම්බර්", "ඔක්තෝබර්", "නොවැම්බර්", "දෙසැම්බර්"]

const supported = new Map<string, boolean>()
function hasLocale(locale: string): boolean {
  let ok = supported.get(locale)
  if (ok === undefined) {
    ok = Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0
    supported.set(locale, ok)
  }
  return ok
}

const needsFallback = (locale: string) => locale.startsWith("si") && !hasLocale(locale)
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

export function formatDateTime(d: Date, locale: string): string {
  if (needsFallback(locale)) return `${d.getFullYear()} ${SI_MONTHS[d.getMonth()]} ${d.getDate()}, ${hhmm(d)}`
  return d.toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
}

export function formatTime(d: Date, locale: string): string {
  return needsFallback(locale) ? hhmm(d) : d.toLocaleTimeString(locale, { timeStyle: "short" })
}

export function formatDate(d: Date, locale: string): string {
  return needsFallback(locale) ? `${d.getFullYear()} ${SI_MONTHS[d.getMonth()]} ${d.getDate()}` : d.toLocaleDateString(locale)
}

/** Short month name ("Jan" style) for chart labels. */
export function shortMonth(d: Date, locale: string): string {
  return needsFallback(locale) ? SI_MONTHS[d.getMonth()]! : d.toLocaleDateString(locale, { month: "short" })
}

/** Day and short month ("5 Jan" style). */
export function dayMonth(d: Date, locale: string): string {
  return needsFallback(locale) ? `${SI_MONTHS[d.getMonth()]} ${d.getDate()}` : d.toLocaleDateString(locale, { day: "numeric", month: "short" })
}

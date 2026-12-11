/** Domain for suggested work emails. */
export const SUGGESTED_EMAIL_DOMAIN = "local.com"

const MAX_PART = 20

/** "Kamal  Perera-Silva" -> ["kamal", "perera", "silva"]: lowercase a–z only, accents removed. */
export function nameParts(fullName: string): string[] {
  return fullName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[\s\-_.']+/)
    .map((p) => p.replace(/[^a-z]/g, "").slice(0, MAX_PART))
    .filter((p) => p.length > 0)
}

/**
 * Short, memorable usernames from a full name, best first. Middle names are skipped:
 * "Kamal Nuwan Perera" -> kamal, kamal.perera, kamalp, then kamal + a 2-digit number (for when the others are taken).
 */
export function usernameCandidates(fullName: string, random: () => number = Math.random): string[] {
  const parts = nameParts(fullName)
  if (parts.length === 0) return []
  const first = parts[0]!
  const last = parts.length > 1 ? parts[parts.length - 1]! : null
  const out = [first]
  if (last) out.push(`${first}.${last}`, `${first}${last[0]}`)
  // Up to three distinct numbers; bounded, and stepped on collision, so it always ends.
  const target = out.length + 3
  let n = 10 + Math.floor(random() * 90)
  for (let tries = 0; out.length < target && tries < 90; tries++) {
    const candidate = `${first}${n}`
    if (out.includes(candidate)) n = n === 99 ? 10 : n + 1
    else {
      out.push(candidate)
      n = 10 + Math.floor(random() * 90)
    }
  }
  return out
}

export const emailCandidates = (fullName: string, random?: () => number) =>
  usernameCandidates(fullName, random).map((u) => `${u}@${SUGGESTED_EMAIL_DOMAIN}`)

/**
 * Tracks whether the work email is still "ours" to fill. Plain object (no React), so the form can keep one
 * instance and the behaviour is unit-tested on its own.
 */
export class EmailSuggester {
  private auto = true
  private list: string[] = []
  private index = 0

  constructor(private readonly random: () => number = Math.random) {}

  /** The name changed: returns the email to put in the field, or null to leave the field alone. */
  nameChanged(fullName: string): string | null {
    this.list = emailCandidates(fullName, this.random)
    this.index = 0
    return this.auto ? (this.list[0] ?? "") : null
  }

  /** The person typed in the email field: their text wins, unless they emptied it. */
  emailTyped(value: string): void {
    this.auto = value === ""
  }

  /** "Suggest another": the next variation, wrapping around; null when there is no name yet. */
  next(): string | null {
    if (this.list.length === 0) return null
    this.index = (this.index + 1) % this.list.length
    this.auto = true
    return this.list[this.index]!
  }

  /** True while the field holds one of our suggestions (so a "taken" answer can move on to the next). */
  get isAuto(): boolean {
    return this.auto && this.list.length > 1
  }
}

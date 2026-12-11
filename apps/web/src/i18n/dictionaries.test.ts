import { LANGUAGES, PERMISSION_CATALOG } from "@spera-tea/shared"
import { describe, expect, it } from "vitest"
import { PRIVILEGE_PRESETS, PRIVILEGE_SECTIONS, privilegeDescription, privilegeTitle } from "@/lib/privileges"
import { formatDuration, periodLabel } from "@/lib/report-format"
import { actionLabel } from "@/lib/audit-format"
import { dictionaries } from "./dictionaries"
import { apiErrorMessage, translateMessage } from "./translate"
import { ApiError } from "@/lib/api"

/** Every leaf as "path → value", so two dictionaries can be compared shape for shape. */
function leafValues(value: unknown, path = ""): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) for (const [p, leaf] of leafValues(v, path ? `${path} › ${k}` : k)) out.set(p, leaf)
  } else {
    out.set(path, value)
  }
  return out
}
const leaves = (value: unknown) => new Map([...leafValues(value)].map(([p, v]) => [p, typeof v]))

describe("dictionaries", () => {
  const en = leaves(dictionaries.en)

  it.each(LANGUAGES.filter((l) => l !== "en"))("%s has exactly the English keys, with the same kinds", (lang) => {
    const other = leaves(dictionaries[lang])
    expect([...other.keys()].sort()).toEqual([...en.keys()].sort())
    for (const [path, kind] of en) expect([path, other.get(path)]).toEqual([path, kind])
  })

  it.each(LANGUAGES)("%s has no blank texts", (lang) => {
    const blanks = [...leafValues(dictionaries[lang])].filter(([, v]) => typeof v === "string" && !v.trim())
    expect(blanks).toEqual([])
  })

  it("Sinhala and Tamil are actually translated (not English copies) for main labels", () => {
    for (const lang of ["si", "ta"] as const) {
      const d = dictionaries[lang]
      expect(d.nav.items["/dashboard"]).not.toBe(dictionaries.en.nav.items["/dashboard"])
      expect(d.shop.accept).not.toBe(dictionaries.en.shop.accept)
      expect(d.people.title).not.toBe(dictionaries.en.people.title)
    }
  })
})

describe("privileges", () => {
  it("has a title and description for every catalog privilege, in every language", () => {
    for (const lang of LANGUAGES) {
      for (const p of PERMISSION_CATALOG) {
        expect(dictionaries[lang].access.privileges[p.code]?.title).toBeTruthy()
        expect(dictionaries[lang].access.privileges[p.code]?.description).toBeTruthy()
      }
      for (const s of PRIVILEGE_SECTIONS) expect(dictionaries[lang].access.sections[s.id]?.title).toBeTruthy()
      for (const p of PRIVILEGE_PRESETS) expect(dictionaries[lang].access.presets[p.id]?.title).toBeTruthy()
    }
  })

  it("English titles and descriptions match the shared catalog", () => {
    for (const p of PERMISSION_CATALOG) {
      expect(privilegeTitle(dictionaries.en, p.code)).toBe(p.title)
      expect(privilegeDescription(dictionaries.en, p.code, p.description)).toBe(p.description)
    }
  })

  it("translates the built-in description but keeps one an administrator rewrote", () => {
    const p = PERMISSION_CATALOG[0]!
    expect(privilegeDescription(dictionaries.si, p.code, p.description)).toBe(dictionaries.si.access.privileges[p.code].description)
    expect(privilegeDescription(dictionaries.si, p.code, "Our own wording")).toBe("Our own wording")
    expect(privilegeTitle(dictionaries.ta, "NOT_A_CODE")).toBe(dictionaries.ta.access.unknownPrivilege)
  })
})

describe("formatting helpers", () => {
  it("formats durations per language", () => {
    expect(formatDuration(90)).toBe("2 min")
    expect(formatDuration(3720, dictionaries.ta)).toBe(dictionaries.ta.time.hoursMinutes(1, "02"))
    expect(formatDuration(null, dictionaries.si)).toBe("—")
  })

  it("keeps English period labels and localizes month names otherwise", () => {
    expect(periodLabel("2026-01-05")).toBe("5 Jan")
    expect(periodLabel("2026-03", true)).toBe("Mar ’26")
    expect(periodLabel("2026-03", false, "ta-LK")).not.toContain("Mar")
  })

  it("labels known audit actions per language and derives unknown ones", () => {
    expect(actionLabel("ROLE_CREATED", dictionaries.si)).toBe(dictionaries.si.audit.actions.ROLE_CREATED)
    expect(actionLabel("SOMETHING_NEW_HAPPENED")).toBe("Something new happened")
  })

  it("translates known validation and server messages", () => {
    expect(translateMessage(dictionaries.ta, "Enter a number")).toBe(dictionaries.ta.validation.enterNumber)
    expect(translateMessage(dictionaries.si, "At least 3")).toBe(dictionaries.si.validation.minNumber(3))
    expect(translateMessage(dictionaries.si, "Some unknown sentence")).toBe("Some unknown sentence")
    const err = new ApiError(403, "FORBIDDEN", "You do not have permission")
    expect(apiErrorMessage(dictionaries.ta, err)).toBe(dictionaries.ta.errors.FORBIDDEN)
  })
})

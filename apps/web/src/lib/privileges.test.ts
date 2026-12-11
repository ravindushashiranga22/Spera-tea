import { PERMISSION_CATALOG, PERMISSION_CODES } from "@spera-tea/shared"
import { describe, expect, it } from "vitest"
import { ALL_SECTION_CODES, PRIVILEGE_PRESETS, applyWithin, permissionTitle, privilegeChanges, sectionOf } from "./privileges"

describe("privilege display layer", () => {
  it("puts every privilege in exactly one section", () => {
    expect([...ALL_SECTION_CODES].sort()).toEqual([...PERMISSION_CODES].sort())
    expect(new Set(ALL_SECTION_CODES).size).toBe(ALL_SECTION_CODES.length)
    for (const c of PERMISSION_CODES) expect(sectionOf(c)).toBeDefined()
  })

  it("has a plain-English title for every privilege, never the code", () => {
    for (const p of PERMISSION_CATALOG) {
      expect(p.title).not.toMatch(/[A-Z]{2,}_/)
      expect(permissionTitle(p.code)).toBe(p.title)
    }
    expect(permissionTitle("SOMETHING_ELSE")).toBe("Unknown privilege")
  })

  it("presets only use real privileges", () => {
    for (const p of PRIVILEGE_PRESETS) for (const c of p.codes) expect(PERMISSION_CODES).toContain(c)
  })

  it("counts what was added and removed", () => {
    expect(privilegeChanges(["A", "B"], new Set(["B", "C"]))).toEqual({ added: ["C"], removed: ["A"] })
  })

  it("applies a preset only to privileges the editor may change (grant ceiling)", () => {
    const next = applyWithin(new Set(["LOCKED_ON", "X"]), ["Y", "LOCKED_OFF"], ["LOCKED_ON", "LOCKED_OFF", "X", "Y"], (c) => !c.startsWith("LOCKED"))
    expect([...next].sort()).toEqual(["LOCKED_ON", "Y"])
  })
})

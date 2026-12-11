import { describe, expect, it } from "vitest"
import { actionLabel, changeLines } from "./audit-format"
import { formatDuration, periodLabel, startOfLocalWeek, toCsv } from "./report-format"

describe("report formatting", () => {
  it("formats durations", () => {
    expect(formatDuration(null)).toBe("—")
    expect(formatDuration(42)).toBe("42 s")
    expect(formatDuration(450)).toBe("8 min")
    expect(formatDuration(3_900)).toBe("1 h 05 min")
  })

  it("labels day, ISO week and month periods", () => {
    expect(periodLabel("2026-01-05")).toBe("5 Jan")
    expect(periodLabel("2026-W02")).toBe("W02 2026")
    expect(periodLabel("2026-12")).toBe("Dec 2026")
    expect(periodLabel("2026-12", true)).toBe("Dec ’26")
    expect(periodLabel("2026-W02", true)).toBe("W02")
  })

  it("starts weeks on Monday", () => {
    expect(startOfLocalWeek(new Date(2026, 11, 13)).getDate()).toBe(7) // Sunday 13 Dec → Monday 7 Dec
    expect(startOfLocalWeek(new Date(2026, 11, 7)).getDate()).toBe(7)
  })

  it("writes CSV that spreadsheets cannot run as formulas", () => {
    expect(toCsv(["Name", "Cups"], [["=HYPERLINK(\"x\")", 3], ["Ann, B", -2]])).toBe(
      'Name,Cups\r\n"\'=HYPERLINK(""x"")",3\r\n"Ann, B",\'-2',
    )
  })
})

describe("audit formatting", () => {
  it("humanises actions and change sets", () => {
    expect(actionLabel("EMPLOYEE_ROLES_CHANGED")).toBe("Employee roles changed")
    expect(changeLines({ maxOpenRequestsPerUser: { from: 2, to: 1 }, requestCutoffMessage: { from: null, to: "Closed" } })).toEqual([
      "maxOpenRequestsPerUser: 2 → 1",
      "requestCutoffMessage: — → Closed",
    ])
    expect(changeLines({ added: ["A", "B"], removed: [] })).toEqual(["added: A, B", "removed: none"])
    expect(changeLines(undefined)).toEqual([])
  })
})

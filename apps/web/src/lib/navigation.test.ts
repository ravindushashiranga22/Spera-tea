import { PERMISSION_CODES } from "@spera-tea/shared"
import { describe, expect, it } from "vitest"
import { NAV_ITEMS, activeHref, homePath, safeNextPath, visibleNav } from "./navigation"

describe("visibleNav", () => {
  it("shows nothing without permissions", () => {
    expect(visibleNav([])).toEqual([])
  })

  it("shows employee areas to employees and admin areas only to holders of admin permissions", () => {
    const employee = visibleNav(["CREATE_TEA_REQUEST", "VIEW_OWN_REQUESTS", "CANCEL_OWN_REQUEST"]).map((i) => i.href)
    expect(employee).toEqual(["/dashboard", "/requests"])
    const teaMaker = visibleNav(["MANAGE_TEA_REQUESTS", "ACCEPT_TEA_REQUEST"]).map((i) => i.href)
    expect(teaMaker).toEqual(["/tea-shop"])
    const shop = visibleNav(["MANAGE_TEA_REQUESTS", "VIEW_ALL_REQUESTS"]).map((i) => i.href)
    expect(shop).toEqual(["/tea-shop", "/tea-shop/history"])
    const analyst = visibleNav(["VIEW_REPORTS", "VIEW_ALL_REQUESTS"]).map((i) => i.href)
    expect(analyst).toEqual(["/tea-shop/history", "/admin", "/admin/reports", "/admin/requests"])
    expect(visibleNav(["VIEW_REPORTS"]).map((i) => i.href)).toEqual(["/admin", "/admin/reports"])
    expect(visibleNav(["MANAGE_TEA_MENU"]).map((i) => i.href)).toEqual(["/admin/menu"])
  })

  it("shows every area to a user with every permission", () => {
    expect(visibleNav(PERMISSION_CODES)).toHaveLength(NAV_ITEMS.length)
  })

  it("only references real permission codes", () => {
    for (const item of NAV_ITEMS) for (const p of [...item.anyOf, ...(item.allOf ?? [])]) expect(PERMISSION_CODES).toContain(p)
  })
})

describe("homePath", () => {
  it("picks the first usable area, or a no-access page", () => {
    expect(homePath(["MANAGE_TEA_REQUESTS"])).toBe("/tea-shop")
    expect(homePath(["MANAGE_EMPLOYEES"])).toBe("/admin/employees")
    expect(homePath([])).toBe("/no-access")
  })
})

describe("safeNextPath (open-redirect protection)", () => {
  it.each([
    ["/admin/roles", "/admin/roles"],
    ["/dashboard?x=1", "/dashboard?x=1"],
  ])("accepts same-site path %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected)
  })

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null, undefined, "/login"])(
    "rejects %s",
    (input) => {
      expect(safeNextPath(input)).toBeNull()
    },
  )
})

describe("activeHref", () => {
  it("highlights the most specific entry", () => {
    expect(activeHref("/tea-shop/history", NAV_ITEMS)).toBe("/tea-shop/history")
    expect(activeHref("/tea-shop", NAV_ITEMS)).toBe("/tea-shop")
    expect(activeHref("/admin/roles/abc", NAV_ITEMS)).toBe("/admin/roles")
    expect(activeHref("/tea-shopping", NAV_ITEMS)).toBeUndefined()
  })
})

describe("activeHref for admin pages", () => {
  it("highlights the most specific admin entry", () => {
    const items = NAV_ITEMS
    expect(activeHref("/admin", items)).toBe("/admin")
    expect(activeHref("/admin/roles/abc", items)).toBe("/admin/roles")
    expect(activeHref("/admin/reports", items)).toBe("/admin/reports")
  })
})

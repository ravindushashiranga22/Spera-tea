import { describe, expect, it } from "vitest"
import { qs } from "./api"

describe("qs", () => {
  it("encodes values and skips empty ones", () => {
    expect(qs({ page: 2, search: "a&b", status: undefined, empty: "", none: null })).toBe("?page=2&search=a%26b")
    expect(qs({})).toBe("")
  })
})

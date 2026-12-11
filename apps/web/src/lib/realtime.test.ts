import { describe, expect, it } from "vitest"
import { isUrgent, notificationHref } from "@/components/notifications/notification-bell"
import { createDeduper } from "./realtime"

describe("createDeduper", () => {
  it("passes each event id once", () => {
    const fresh = createDeduper()
    expect(fresh("a")).toBe(true)
    expect(fresh("a")).toBe(false)
    expect(fresh("b")).toBe(true)
  })

  it("forgets the oldest ids beyond its limit", () => {
    const fresh = createDeduper(2)
    fresh("a")
    fresh("b")
    fresh("c")
    expect(fresh("a")).toBe(true)
    expect(fresh("c")).toBe(false)
  })
})

describe("notifications", () => {
  it("chimes for new requests and ready tea only", () => {
    expect(isUrgent({ type: "REQUEST_CREATED" })).toBe(true)
    expect(isUrgent({ type: "REQUEST_STATUS_CHANGED", status: "READY" })).toBe(true)
    expect(isUrgent({ type: "REQUEST_STATUS_CHANGED", status: "ACCEPTED" })).toBe(false)
    expect(isUrgent({ type: "REQUEST_STATUS_CHANGED", status: "REJECTED" })).toBe(false)
  })

  it("sends tea makers to the board and employees to their dashboard", () => {
    expect(notificationHref({ type: "REQUEST_CREATED" })).toBe("/tea-shop")
    expect(notificationHref({ type: "REQUEST_STATUS_CHANGED" })).toBe("/dashboard")
  })
})

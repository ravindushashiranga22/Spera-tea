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

  it("opens the order itself when the notification names one", () => {
    const id = "65f0a1b2c3d4e5f6a7b8c9d0"
    expect(notificationHref({ type: "REQUEST_CREATED", requestId: id })).toBe(`/tea-shop?order=${id}`)
    expect(notificationHref({ type: "REQUEST_DUE", requestId: id })).toBe(`/tea-shop?order=${id}`)
  })
})

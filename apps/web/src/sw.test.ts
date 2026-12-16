import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

/**
 * Runs public/sw.js against a stand-in for the service worker global scope and fires the events a browser
 * would send it.
 */
function loadWorker(windows: { url: string; focus: () => Promise<void>; navigate: (u: string) => Promise<void> }[] = []) {
  const listeners: Record<string, (e: unknown) => void> = {}
  const shown: { title: string; options: Record<string, unknown> }[] = []
  const self = {
    location: { origin: "https://tea.example.com" },
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    skipWaiting: vi.fn(),
    registration: { showNotification: vi.fn(async (title: string, options: Record<string, unknown>) => void shown.push({ title, options })) },
    clients: { claim: vi.fn(), matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => null) },
  }
  const code = readFileSync(path.join(import.meta.dirname, "../public/sw.js"), "utf8")
  new Function("self", code)(self)

  const fire = async (type: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> = Promise.resolve()
    listeners[type]!({ ...event, waitUntil: (p: Promise<unknown>) => (pending = p) })
    await pending
  }
  return { self, shown, fire }
}

const pushEvent = (data: unknown) => ({ data: { json: () => data, text: () => JSON.stringify(data) } })

describe("service worker (public/sw.js)", () => {
  it("shows the pushed order update with icon, vibration and a tag", async () => {
    const { shown, fire } = loadWorker()
    await fire("push", pushEvent({ title: "☕ Your tea is ready (#1004)", body: "1 × Plain Tea is ready.", url: "/dashboard", tag: "request-abc" }))
    expect(shown).toHaveLength(1)
    expect(shown[0]!.title).toBe("☕ Your tea is ready (#1004)")
    expect(shown[0]!.options).toMatchObject({
      body: "1 × Plain Tea is ready.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: "request-abc",
      renotify: true,
      data: { url: "/dashboard" },
    })
    expect(shown[0]!.options.vibrate).toEqual([200, 100, 200])
  })

  it("keeps the order link of a new-order teaser and opens that order when tapped", async () => {
    const id = "65f0a1b2c3d4e5f6a7b8c9d0"
    const tab = { url: "https://tea.example.com/tea-shop", focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) }
    const { shown, fire } = loadWorker([tab])
    await fire("push", pushEvent({ title: "🔔 New order arrived", body: "Tap to view details.", url: `/tea-shop?order=${id}`, tag: `new-request-${id}`, requestId: id }))
    expect(shown[0]!.options.data).toEqual({ url: `/tea-shop?order=${id}`, requestId: id })
    await fire("notificationclick", { notification: { close: vi.fn(), data: shown[0]!.options.data } })
    expect(tab.navigate).toHaveBeenCalledWith(`/tea-shop?order=${id}`)
  })

  it("drops an order id that is not one", async () => {
    const { shown, fire } = loadWorker()
    await fire("push", pushEvent({ title: "x", url: "/tea-shop", requestId: "<script>" }))
    expect((shown[0]!.options.data as { requestId?: string }).requestId).toBeUndefined()
  })

  it("still shows something for an empty or non-JSON message", async () => {
    const { shown, fire } = loadWorker()
    await fire("push", { data: null })
    await fire("push", { data: { json: () => JSON.parse("not json"), text: () => "plain text" } })
    expect(shown.map((s) => s.title)).toEqual(["Spera Tea", "plain text"])
  })

  it("never opens another site from a notification", async () => {
    const { shown, fire } = loadWorker()
    await fire("push", pushEvent({ title: "x", url: "https://evil.example.com/phish" }))
    await fire("push", pushEvent({ title: "y", url: "javascript:alert(1)" }))
    expect(shown.map((s) => (s.options.data as { url: string }).url)).toEqual(["/dashboard", "/dashboard"])
  })

  it("focuses an open tab of the app when tapped", async () => {
    const tab = { url: "https://tea.example.com/requests", focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) }
    const { self, fire } = loadWorker([tab])
    const close = vi.fn()
    await fire("notificationclick", { notification: { close, data: { url: "/dashboard" } } })
    expect(close).toHaveBeenCalled()
    expect(tab.focus).toHaveBeenCalled()
    expect(tab.navigate).toHaveBeenCalledWith("/dashboard")
    expect(self.clients.openWindow).not.toHaveBeenCalled()
  })

  it("opens the app when no tab is open", async () => {
    const other = { url: "https://other.example.com/", focus: vi.fn(async () => {}), navigate: vi.fn(async () => {}) }
    const { self, fire } = loadWorker([other])
    await fire("notificationclick", { notification: { close: vi.fn(), data: { url: "/dashboard" } } })
    expect(other.focus).not.toHaveBeenCalled()
    expect(self.clients.openWindow).toHaveBeenCalledWith("/dashboard")
  })
})

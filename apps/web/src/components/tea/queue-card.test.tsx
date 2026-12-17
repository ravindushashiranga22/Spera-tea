// @vitest-environment jsdom
import type { PermissionCode } from "@spera-tea/shared"
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { canFrom, teaRequest } from "@/test/fixtures"

const held: { current: PermissionCode[] } = { current: [] }
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ can: canFrom(held.current) }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { api } = await import("@/lib/api")
const { QueueCard, markSeen } = await import("./queue-card")

const QUEUE: PermissionCode[] = ["MANAGE_TEA_REQUESTS", "ACCEPT_TEA_REQUEST", "REJECT_TEA_REQUEST", "UPDATE_REQUEST_STATUS"]
const card = (r = teaRequest(), handlers = { onOpen: vi.fn() }) => {
  render(<QueueCard request={r} now={Date.now()} {...handlers} />)
  return handlers
}

beforeEach(() => {
  vi.mocked(api).mockReset()
  held.current = QUEUE
})

describe("QueueCard", () => {
  it("shows who ordered what, with the instructions", () => {
    card()
    expect(screen.getByText(/Nimal Perera/)).toBeTruthy()
    expect(screen.getByText(/Engineering/)).toBeTruthy()
    expect(screen.getByText("Milk Tea")).toBeTruthy()
    expect(screen.getByText("Less sugar, room 4")).toBeTruthy()
  })

  it.each(["PENDING", "ACCEPTED", "READY"] as const)("a %s order has no buttons, even for someone allowed every step", (status) => {
    card(teaRequest({ status }))
    for (const name of [/Accept/, /Reject/, /Mark delivered/, /Mark ready/]) expect(screen.queryByRole("button", { name })).toBeNull()
    // The order's name is the only button: opening it finishes it (docs/order-seen.md).
    expect(screen.getAllByRole("button")).toHaveLength(1)
  })

  it("a tap on the order opens it", () => {
    const h = card()
    fireEvent.click(screen.getByRole("button", { name: /#1001 · Nimal Perera/ }))
    expect(h.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: teaRequest().id }))
  })
})

describe("markSeen", () => {
  it("is sent each time the tea shop opens an order, asking the server to record Seen and Done", async () => {
    vi.mocked(api).mockResolvedValue({})
    const id = "65f0a1b2c3d4e5f6a7b8c9d3"
    await markSeen(id)
    await markSeen(id)
    expect(api).toHaveBeenCalledTimes(2)
    expect(api).toHaveBeenLastCalledWith(`/tea-requests/${id}/seen`, { method: "POST", body: { open: true } })
  })

  it("leaves the board working if it could not be recorded", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("offline"))
    expect(await markSeen("65f0a1b2c3d4e5f6a7b8c9d2")).toBeNull()
  })
})

describe("QueueCard on screen", () => {
  it("showing a card marks nothing: only opening the order does", async () => {
    // A browser that reports the card as visible straight away.
    const observers: IntersectionObserverCallback[] = []
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: IntersectionObserverCallback) { observers.push(cb) }
      observe() {}
      disconnect() {}
    })
    card()
    await new Promise((r) => setTimeout(r, 1_200))
    expect(api).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

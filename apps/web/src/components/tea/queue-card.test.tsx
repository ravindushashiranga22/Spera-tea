// @vitest-environment jsdom
import type { PermissionCode } from "@spera-tea/shared"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { canFrom, teaRequest } from "@/test/fixtures"

const held: { current: PermissionCode[] } = { current: [] }
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ can: canFrom(held.current) }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { api } = await import("@/lib/api")
const { QueueCard, markSeen } = await import("./queue-card")

const QUEUE: PermissionCode[] = ["MANAGE_TEA_REQUESTS", "ACCEPT_TEA_REQUEST", "REJECT_TEA_REQUEST", "UPDATE_REQUEST_STATUS"]
const card = (r = teaRequest(), handlers = { onChanged: vi.fn(), onOpen: vi.fn() }) => {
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

  it("a waiting order has no Accept or Reject, even for someone allowed both", () => {
    card()
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /Reject/ })).toBeNull()
    // The order's name is the only button: opening it accepts it (docs/order-seen.md).
    expect(screen.getAllByRole("button")).toHaveLength(1)
  })

  it("a tap on the order opens it", () => {
    const h = card()
    fireEvent.click(screen.getByRole("button", { name: /#1001 · Nimal Perera/ }))
    expect(h.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: teaRequest().id }))
  })

  it("offers only the actions the user's permissions allow", () => {
    held.current = ["MANAGE_TEA_REQUESTS"]
    card(teaRequest({ status: "ACCEPTED" }))
    expect(screen.queryByRole("button", { name: "Mark delivered" })).toBeNull()
  })

  it("delivers an accepted order in one tap (two-column board)", () => {
    const onMove = vi.fn()
    render(<QueueCard request={teaRequest({ status: "ACCEPTED" })} now={Date.now()} onChanged={vi.fn()} onOpen={vi.fn()} onMove={onMove} />)
    expect(screen.queryByRole("button", { name: "Start preparing" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Mark delivered" }))
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ status: "ACCEPTED" }), "DELIVERED")
  })

  it("shows the next step for each status", () => {
    card(teaRequest({ status: "READY" }))
    expect(screen.getByRole("button", { name: "Mark delivered" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull()
  })

  it("sends the status it was showing, so a stale card cannot overwrite a newer change", async () => {
    vi.mocked(api).mockResolvedValue({})
    const h = card(teaRequest({ status: "ACCEPTED" }))
    fireEvent.click(screen.getByRole("button", { name: "Mark delivered" }))
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith(`/tea-requests/${teaRequest().id}/status`, {
      method: "PATCH",
      body: { status: "DELIVERED", expectedStatus: "ACCEPTED" },
    })
  })
})

describe("QueueCard on the board", () => {
  it("hands the move to the board at once instead of waiting for the server", () => {
    const onMove = vi.fn()
    render(<QueueCard request={teaRequest({ status: "ACCEPTED" })} now={Date.now()} onChanged={vi.fn()} onOpen={vi.fn()} onMove={onMove} />)
    fireEvent.click(screen.getByRole("button", { name: "Mark delivered" }))
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: teaRequest().id }), "DELIVERED")
    expect(api).not.toHaveBeenCalled()
  })

  it("cannot be tapped again while its move is being saved", () => {
    const onMove = vi.fn()
    render(<QueueCard request={teaRequest({ status: "ACCEPTED" })} now={Date.now()} onChanged={vi.fn()} onOpen={vi.fn()} onMove={onMove} moving />)
    const deliver = screen.getByRole("button", { name: "Mark delivered" }) as HTMLButtonElement
    expect(deliver.disabled).toBe(true)
    fireEvent.click(deliver)
    expect(onMove).not.toHaveBeenCalled()
  })
})

describe("markSeen", () => {
  it("reports an order once per tab, unless forced (a tapped notification)", async () => {
    vi.mocked(api).mockResolvedValue({})
    const id = "65f0a1b2c3d4e5f6a7b8c9d1"
    await markSeen(id)
    await markSeen(id)
    expect(api).toHaveBeenCalledTimes(1)
    expect(api).toHaveBeenCalledWith(`/tea-requests/${id}/seen`, { method: "POST" })
    await markSeen(id, true)
    expect(api).toHaveBeenCalledTimes(2)
  })

  it("asks the server to accept the order when a tea maker opens it, every time", async () => {
    vi.mocked(api).mockResolvedValue({})
    const id = "65f0a1b2c3d4e5f6a7b8c9d3"
    await markSeen(id)
    await markSeen(id, false, true)
    await markSeen(id, false, true)
    expect(api).toHaveBeenCalledTimes(3)
    expect(api).toHaveBeenLastCalledWith(`/tea-requests/${id}/seen`, { method: "POST", body: { open: true } })
  })

  it("tries again later if it could not be recorded", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({})
    const id = "65f0a1b2c3d4e5f6a7b8c9d2"
    expect(await markSeen(id)).toBeNull()
    await markSeen(id)
    expect(api).toHaveBeenCalledTimes(2)
  })
})

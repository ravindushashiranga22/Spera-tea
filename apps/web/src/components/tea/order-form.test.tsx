// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { id, teaItem, teaRequest } from "@/test/fixtures"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span data-testid="img">{p.alt}</span> }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { ApiError, api } = await import("@/lib/api")
const { OrderForm } = await import("./order-form")

const menu = [teaItem(), teaItem({ id: id(11), name: "Plain Tea", maxQuantityPerRequest: 5 }), teaItem({ id: id(12), name: "Green Tea", isAvailable: false })]
const placeOrder = () => screen.getByRole("button", { name: /Place order|Send/ })

beforeEach(() => {
  vi.mocked(api).mockReset()
})

describe("OrderForm", () => {
  it("cannot be sent until something is chosen", () => {
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
    expect((placeOrder() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "One more Milk Tea" }))
    expect((placeOrder() as HTMLButtonElement).disabled).toBe(false)
  })

  it("stops at the item's maximum per order", () => {
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
    const more = screen.getByRole("button", { name: "One more Milk Tea" }) as HTMLButtonElement
    for (let i = 0; i < 5; i++) fireEvent.click(more)
    expect(more.disabled).toBe(true)
    expect(screen.getByRole("group", { name: "Milk Tea quantity" }).textContent).toContain("3")
  })

  it("does not offer unavailable items", () => {
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
    expect(screen.getByText("Unavailable now")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "One more Green Tea" })).toBeNull()
  })

  it("sends the chosen items and instructions, then clears the form", async () => {
    const onPlaced = vi.fn()
    vi.mocked(api).mockResolvedValue(teaRequest())
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={onPlaced} />)
    fireEvent.click(screen.getByRole("button", { name: "One more Plain Tea" }))
    fireEvent.click(screen.getByRole("button", { name: "One more Plain Tea" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Room 4  " } })
    fireEvent.click(placeOrder())
    await waitFor(() => expect(onPlaced).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith("/tea-requests", { method: "POST", body: { items: [{ teaItemId: id(11), quantity: 2 }], instructions: "Room 4" } })
    expect(screen.getByRole("group", { name: "Plain Tea quantity" }).textContent).toContain("0")
  })

  it("shows the server's reason when an order is refused", async () => {
    vi.mocked(api).mockImplementation(async () => {
      throw new ApiError(409, "OPEN_REQUEST_LIMIT", "You already have 2 open requests.")
    })
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "One more Milk Tea" }))
    fireEvent.click(placeOrder())
    expect((await screen.findByRole("alert")).textContent).toContain("You already have 2 open requests.")
  })
})

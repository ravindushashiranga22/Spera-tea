// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { id, teaItem, teaRequest } from "@/test/fixtures"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span data-testid="img">{p.alt}</span> }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { api } = await import("@/lib/api")
const { OrderForm } = await import("./order-form")
const { ScheduleBadge } = await import("./schedule")

// Colombo is UTC+05:30. Monday 14 December 2026, 08:00 office time.
const at = (time: string) => new Date(`2026-12-14T${time}:00+05:30`)
const SETTINGS = { officeTimeZone: "Asia/Colombo", officeStartHour: 7, officeEndHour: 18 }
const menu = [teaItem({ id: id(11), name: "Milk Coffee" })]
const posted = () => vi.mocked(api).mock.calls.filter(([path, init]) => path === "/tea-requests" && init?.method === "POST")

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(at("08:00"))
})
afterAll(() => {
  vi.useRealTimers()
})
beforeEach(() => {
  vi.mocked(api).mockReset()
  vi.mocked(api).mockImplementation(async (path: string) => (path === "/settings" ? SETTINGS : teaRequest())) as never
})

async function chooseTime() {
  render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
  fireEvent.click(screen.getByRole("button", { name: "One more Milk Coffee" }))
  fireEvent.click(screen.getByRole("radio", { name: "At a set time" }))
}

describe("ordering for a time", () => {
  it("orders as soon as possible unless a time is chosen", async () => {
    render(<OrderForm menu={menu} onRetry={vi.fn()} onPlaced={vi.fn()} />)
    expect(screen.getByRole("radio", { name: "As soon as possible" }).getAttribute("aria-checked")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "One more Milk Coffee" }))
    fireEvent.click(screen.getByRole("button", { name: /Send request/ }))
    await waitFor(() => expect(posted()).toHaveLength(1))
    expect((posted()[0]![1] as { body: { scheduledFor?: string } }).body.scheduledFor).toBeUndefined()
  })

  it("sends a quick-pick time as that time today in the office's time zone", async () => {
    await chooseTime()
    fireEvent.click(await screen.findByRole("button", { name: "09:00" }))
    expect(screen.getByText("For 09:00")).toBeTruthy() // in the order summary
    fireEvent.click(screen.getByRole("button", { name: /Send request/ }))
    await waitFor(() => expect(posted()).toHaveLength(1))
    expect((posted()[0]![1] as { body: { scheduledFor?: string } }).body.scheduledFor).toBe("2026-12-14T03:30:00.000Z")
  })

  it("explains a time that is too soon or outside office hours, and sends nothing", async () => {
    await chooseTime()
    const input = screen.getByLabelText("Time")
    fireEvent.change(input, { target: { value: "08:05" } })
    expect(screen.getByText(/at least 10 minutes from now/)).toBeTruthy()
    fireEvent.change(input, { target: { value: "19:00" } })
    await waitFor(() => expect(screen.getByText("Choose a time between 07:00 and 18:00.")).toBeTruthy())
    fireEvent.click(screen.getByRole("button", { name: /Send request/ }))
    await act(async () => {})
    expect(posted()).toHaveLength(0)
  })

  it("asks for a time when none was chosen", async () => {
    await chooseTime()
    fireEvent.click(screen.getByRole("button", { name: /Send request/ }))
    expect(await screen.findByText("Choose a time first.")).toBeTruthy()
    expect(posted()).toHaveLength(0)
  })
})

describe("the time badge", () => {
  const badge = (scheduledFor: string | null, now: string, extra: { status?: "PENDING" | "DELIVERED"; audience?: "shop" } = {}) => {
    const { container, unmount } = render(
      <ScheduleBadge request={{ scheduledFor, status: extra.status ?? "PENDING" }} audience={extra.audience} now={at(now)} />,
    )
    const text = container.textContent
    const state = container.querySelector("[data-schedule]")?.getAttribute("data-schedule")
    unmount()
    return { text, state }
  }

  it("says ASAP, or the time for the employee and the tea shop", () => {
    expect(badge(null, "08:00").text).toBe("ASAP")
    expect(badge(at("09:00").toISOString(), "08:00").text).toBe("For 09:00")
    expect(badge(at("09:00").toISOString(), "08:00", { audience: "shop" }).text).toBe("Due 09:00")
  })

  it("warns as the time comes, and stops once the order is finished", () => {
    const nine = at("09:00").toISOString()
    expect(badge(nine, "08:50")).toEqual({ text: "Due soon · 09:00", state: "DUE_SOON" })
    expect(badge(nine, "09:02")).toEqual({ text: "Due now · 09:00", state: "DUE_NOW" })
    expect(badge(nine, "09:20")).toEqual({ text: "Late · 09:00", state: "LATE" })
    expect(badge(nine, "09:20", { status: "DELIVERED" })).toEqual({ text: "For 09:00", state: "DONE" })
  })
})

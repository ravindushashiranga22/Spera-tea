// @vitest-environment jsdom
import type { HabitNudgeDto } from "@spera-tea/shared"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { id, teaItem, teaRequest } from "@/test/fixtures"

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { ApiError, api } = await import("@/lib/api")
const { HabitNudgeCard } = await import("./habit-nudge")

const nudge = (overrides: Partial<HabitNudgeDto> = {}): HabitNudgeDto => ({
  id: id(50),
  day: "2026-12-14",
  status: "SENT",
  minuteOfDay: 8 * 60,
  pattern: "WEEKDAYS",
  suggestion: { teaItemId: id(11), name: "Black Coffee", quantity: 2, instructions: "No sugar" },
  createdAt: new Date().toISOString(),
  ...overrides,
})
const menu = [teaItem(), teaItem({ id: id(11), name: "Black Coffee", maxQuantityPerRequest: 3 })]
const confirmButton = () => screen.getByRole("button", { name: /Confirm & order/ }) as HTMLButtonElement

beforeEach(() => {
  vi.mocked(api).mockReset()
})

describe("HabitNudgeCard", () => {
  it("starts from the usual order and says when it is usually had", () => {
    render(<HabitNudgeCard nudge={nudge()} menu={menu} onClosed={vi.fn()} onPlaced={vi.fn()} />)
    expect(screen.getByText("Your usual Black Coffee?")).toBeTruthy()
    expect(screen.getByText(/usual 08:00 Black Coffee/)).toBeTruthy()
    expect(screen.getByRole("group", { name: "Cups" }).textContent).toContain("2")
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("No sugar")
  })

  it("orders only when confirmed, with the person's changes", async () => {
    const onPlaced = vi.fn()
    const onClosed = vi.fn()
    vi.mocked(api).mockResolvedValue({ request: teaRequest({ requestNo: 1042 }) })
    render(<HabitNudgeCard nudge={nudge()} menu={menu} onClosed={onClosed} onPlaced={onPlaced} />)
    expect(api).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "One more Black Coffee" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Less sugar " } })
    fireEvent.click(confirmButton())
    await waitFor(() => expect(onPlaced).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith(`/habits/nudges/${id(50)}/confirm`, {
      method: "POST",
      body: { items: [{ teaItemId: id(11), quantity: 3 }], instructions: "Less sugar" },
    })
    expect(onClosed).toHaveBeenCalled()
  })

  it("will not confirm a drink that is out of stock, and says to pick another", () => {
    const soldOut = [teaItem(), teaItem({ id: id(11), name: "Black Coffee", isAvailable: false })]
    render(<HabitNudgeCard nudge={nudge()} menu={soldOut} onClosed={vi.fn()} onPlaced={vi.fn()} />)
    expect(screen.getByText(/out of stock right now/)).toBeTruthy()
    expect(confirmButton().disabled).toBe(true)
  })

  it("\"Not today\" dismisses without ordering", async () => {
    const onClosed = vi.fn()
    vi.mocked(api).mockResolvedValue({})
    render(<HabitNudgeCard nudge={nudge()} menu={menu} onClosed={onClosed} onPlaced={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Not today" }))
    await waitFor(() => expect(onClosed).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith(`/habits/nudges/${id(50)}/dismiss`, { method: "POST" })
  })

  it("shows the server's reason and closes a suggestion that was already handled", async () => {
    const onClosed = vi.fn()
    vi.mocked(api).mockImplementation(async () => {
      throw new ApiError(409, "NUDGE_CLOSED", "This suggestion was already ordered or dismissed.")
    })
    render(<HabitNudgeCard nudge={nudge()} menu={menu} onClosed={onClosed} onPlaced={vi.fn()} />)
    fireEvent.click(confirmButton())
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("already ordered or dismissed"))
    expect(onClosed).toHaveBeenCalled()
  })
})

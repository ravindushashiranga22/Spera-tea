// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { teaRequest } from "@/test/fixtures"

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn(async () => ({})) }))

const { RequestDetailDialog } = await import("./request-dialogs")

describe("RequestDetailDialog (the panel a tapped notification opens)", () => {
  it("shows the tea shop who ordered what, the time and the seen receipt, with no Accept or Reject", () => {
    render(<RequestDetailDialog request={teaRequest({ seenAt: new Date().toISOString() })} onClose={vi.fn()} showRequester />)
    const panel = screen.getByRole("dialog")
    expect(within(panel).getByText("Nimal Perera")).toBeTruthy()
    expect(within(panel).getByText(/Engineering · SE-101/)).toBeTruthy()
    expect(within(panel).getByText("Milk Tea")).toBeTruthy()
    expect(within(panel).getByText(/Less sugar, room 4/)).toBeTruthy()
    expect(within(panel).getByText("ASAP")).toBeTruthy()
    expect(within(panel).getByRole("status").textContent).toMatch(/^Seen by the tea shop at /)
    expect(within(panel).queryByRole("button", { name: /Accept|Reject/ })).toBeNull()
  })

  it("does not repeat the requester's own name to the employee", () => {
    render(<RequestDetailDialog request={teaRequest()} onClose={vi.fn()} />)
    expect(screen.queryByText("Nimal Perera")).toBeNull()
  })

  it("shows the employee an accepted order as Done, and the tea shop as Accepted", () => {
    const r = teaRequest({ status: "ACCEPTED", seenAt: new Date().toISOString() })
    const { unmount } = render(<RequestDetailDialog request={r} onClose={vi.fn()} asRequester />)
    const mine = screen.getByRole("dialog")
    expect(within(mine).getAllByText("Done").length).toBeGreaterThan(0)
    expect(within(mine).queryByText("Accepted")).toBeNull()
    unmount()
    render(<RequestDetailDialog request={r} onClose={vi.fn()} showRequester />)
    const shop = screen.getByRole("dialog")
    expect(within(shop).getAllByText("Accepted").length).toBeGreaterThan(0)
    expect(within(shop).queryByText("Done")).toBeNull()
  })
})

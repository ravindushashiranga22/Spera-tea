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

  it("shows an accepted order as Accepted to everyone, on a two-step bar (Waiting → Accepted)", () => {
    const r = teaRequest({ status: "ACCEPTED", seenAt: new Date().toISOString() })
    for (const props of [{ asRequester: true }, { showRequester: true }]) {
      const { unmount } = render(<RequestDetailDialog request={r} onClose={vi.fn()} {...props} />)
      const panel = screen.getByRole("dialog")
      expect(within(panel).getAllByText("Accepted").length).toBeGreaterThan(0)
      expect(within(panel).queryByText(/Done|Delivered/)).toBeNull()
      expect(within(panel).getByRole("list", { name: /Accepted/ }).querySelectorAll("li")).toHaveLength(2)
      unmount()
    }
  })

  it("shows an older Delivered order as Accepted, without the Delivered step in its history", () => {
    const at = new Date().toISOString()
    const by = { id: "6b0000000000000000000009", fullName: "Gauri" }
    const r = teaRequest({
      status: "DELIVERED",
      seenAt: at,
      statusHistory: [
        { from: null, to: "PENDING", at, by: { id: "6b0000000000000000000002", fullName: "Nimal Perera" } },
        { from: "PENDING", to: "ACCEPTED", at, by },
        { from: "ACCEPTED", to: "DELIVERED", at, by },
      ],
    })
    render(<RequestDetailDialog request={r} onClose={vi.fn()} asRequester />)
    const panel = screen.getByRole("dialog")
    expect(within(panel).queryByText("Delivered")).toBeNull()
    expect(within(panel).getAllByText("Accepted").length).toBeGreaterThan(0)
    expect(within(panel).getByText(/by Gauri/)).toBeTruthy()
  })
})

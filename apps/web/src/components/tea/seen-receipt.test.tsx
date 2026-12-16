// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { dictionaries } from "@/i18n/dictionaries"
import { SeenReceipt } from "./request-status"

describe("SeenReceipt", () => {
  it("says Unseen while the tea shop has not opened a new order", () => {
    render(<SeenReceipt request={{ status: "PENDING", seenAt: null }} />)
    const receipt = screen.getByRole("status")
    expect(receipt.textContent).toBe("Unseen by the tea shop")
    expect(receipt.dataset.seen).toBe("false")
  })

  it("says Seen with the time once it has", () => {
    render(<SeenReceipt request={{ status: "PENDING", seenAt: "2026-12-16T04:32:00.000Z" }} />)
    const receipt = screen.getByRole("status")
    expect(receipt.dataset.seen).toBe("true")
    expect(receipt.textContent).toMatch(/^Seen by the tea shop at /)
  })

  it("shows nothing for finished orders, or for old orders already in progress without a receipt", () => {
    const { container } = render(
      <>
        <SeenReceipt request={{ status: "DELIVERED", seenAt: "2026-12-16T04:32:00.000Z" }} />
        <SeenReceipt request={{ status: "ACCEPTED", seenAt: null }} />
      </>,
    )
    expect(container.textContent).toBe("")
  })

  it("is written in every language", () => {
    for (const t of Object.values(dictionaries)) {
      expect(t.tea.unseen).toBeTruthy()
      expect(t.tea.seenAt("10:02")).toContain("10:02")
    }
  })
})

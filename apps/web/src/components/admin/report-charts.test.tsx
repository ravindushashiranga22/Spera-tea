// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { RequestsBarChart, StatTile } from "./report-charts"

const data = [
  { period: "2026-12-08", total: 0, delivered: 0, rejected: 0, cancelled: 0 },
  { period: "2026-12-09", total: 4, delivered: 3, rejected: 1, cancelled: 0 },
  { period: "2026-12-10", total: 2, delivered: 1, rejected: 0, cancelled: 1 },
]

describe("dashboard widgets", () => {
  it("StatTile shows its value, or a placeholder while loading", () => {
    const { rerender, container } = render(<StatTile label="Open now" value={undefined} />)
    expect(container.querySelector('[data-slot="skeleton"], .animate-pulse')).toBeTruthy()
    rerender(<StatTile label="Open now" value={7} hint="2 ready" />)
    expect(screen.getByText("7")).toBeTruthy()
    expect(screen.getByText("2 ready")).toBeTruthy()
  })

  it("RequestsBarChart totals the series and exposes every period as an accessible table", () => {
    render(<RequestsBarChart title="Requests per day" data={data} />)
    expect(screen.getByText("6 in total")).toBeTruthy()
    const table = screen.getByRole("table")
    const rows = within(table).getAllByRole("row")
    expect(rows).toHaveLength(4) // header + 3 periods, zero days included
    expect(rows[2]!.textContent).toBe("9 Dec4310")
  })

  it("scales bars to the largest period", () => {
    const { container } = render(<RequestsBarChart title="t" data={data} />)
    const heights = [...container.querySelectorAll<HTMLElement>(".rounded-t-\\[4px\\]")].map((b) => b.style.height)
    expect(heights).toEqual(["0%", "100%", "50%"])
  })
})

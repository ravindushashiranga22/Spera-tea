// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const setTheme = vi.fn()
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme }) }))
const { THEME_OPTIONS, ThemeToggle } = await import("./theme-toggle")

describe("ThemeToggle", () => {
  it("offers light, dark and system, behind an accessible button", () => {
    expect(THEME_OPTIONS.map((o) => o.value)).toEqual(["light", "dark", "system"])
    render(<ThemeToggle />)
    expect(screen.getByRole("button", { name: "Change theme" })).toBeTruthy()
  })
})

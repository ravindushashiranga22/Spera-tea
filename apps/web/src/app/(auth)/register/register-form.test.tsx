// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))
const { api } = await import("@/lib/api")
const { RegisterForm } = await import("./register-form")

const OPTIONS = {
  roles: [{ id: "b".repeat(24), name: "QA Engineer" }],
}

beforeEach(() => {
  vi.mocked(api).mockReset()
})

describe("RegisterForm", () => {
  it("tells people sign-up is closed when no role is open for it", async () => {
    vi.mocked(api).mockResolvedValue({ roles: [] })
    render(<RegisterForm />)
    expect((await screen.findByRole("alert")).textContent).toMatch(/sign-up is closed/i)
    expect(screen.queryByRole("button", { name: /create account/i })).toBeNull()
  })

  it("checks every field (including matching passwords) before calling the server", async () => {
    vi.mocked(api).mockResolvedValue(OPTIONS)
    render(<RegisterForm />)
    fireEvent.change(await screen.findByLabelText("Full name"), { target: { value: "Kamal" } })
    fireEvent.change(screen.getByLabelText("Work email"), { target: { value: "kamal@example.com" } })
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "a-long-password-1" } })
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "something-else-12" } })
    fireEvent.click(screen.getByRole("button", { name: /create account/i }))

    expect(await screen.findByText("Passwords do not match")).toBeTruthy()
    expect(screen.getByText("Choose your role", { selector: "[data-slot=field-error], [role=alert], div, p" })).toBeTruthy()
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1)) // only the options request
    expect(vi.mocked(api).mock.calls[0]![0]).toBe("/auth/register/options")
  })

  it("fills the work email from the full name, and leaves it alone once the person edits it", async () => {
    vi.mocked(api).mockResolvedValue(OPTIONS)
    render(<RegisterForm />)
    const name = await screen.findByLabelText("Full name")
    const email = screen.getByLabelText("Work email") as HTMLInputElement
    expect(screen.queryByLabelText("Employee ID")).toBeNull()
    expect(screen.queryByLabelText("Department")).toBeNull()
    // No role is chosen for the person: the list starts on its placeholder.
    expect(screen.getByRole("combobox", { name: "Role" }).textContent).toContain("Choose your role")

    fireEvent.change(name, { target: { value: "  Kamal Perera " } })
    await waitFor(() => expect(email.value).toBe("kamal@local.com"))

    fireEvent.click(screen.getByRole("button", { name: /suggest another/i }))
    expect(email.value).toBe("kamal.perera@local.com")

    fireEvent.change(email, { target: { value: "kamal.p@company.lk" } })
    fireEvent.change(name, { target: { value: "Kamal Silva" } })
    await new Promise((r) => setTimeout(r, 400))
    expect(email.value).toBe("kamal.p@company.lk")

    // Cleared email + changed name: suggestions take over again; clearing the name clears the suggestion.
    fireEvent.change(email, { target: { value: "" } })
    fireEvent.change(name, { target: { value: "Kasun" } })
    await waitFor(() => expect(email.value).toBe("kasun@local.com"))
    fireEvent.change(name, { target: { value: "" } })
    await waitFor(() => expect(email.value).toBe(""))
  })
})

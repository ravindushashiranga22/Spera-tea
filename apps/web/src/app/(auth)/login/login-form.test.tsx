// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const replace = vi.fn()
const setMe = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }))
vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ me: null, setMe }) }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { ApiError, api } = await import("@/lib/api")
const { LoginForm } = await import("./login-form")

const fill = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } })
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } })
  fireEvent.click(screen.getByRole("button", { name: /sign in/i }))
}

beforeEach(() => {
  vi.mocked(api).mockReset()
  replace.mockReset()
})

describe("LoginForm", () => {
  it("validates the fields before calling the server", async () => {
    render(<LoginForm />)
    fill("not-an-email", "")
    await waitFor(() => expect(screen.getAllByText(/valid email|Required/i).length).toBeGreaterThan(0))
    expect(api).not.toHaveBeenCalled()
  })

  it("shows the server's message for wrong credentials and stays on the page", async () => {
    vi.mocked(api).mockRejectedValue(new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect."))
    render(<LoginForm />)
    fill("nimal@example.com", "wrong-password")
    expect((await screen.findByRole("alert")).textContent).toContain("Email or password is incorrect.")
    expect(replace).not.toHaveBeenCalled()
  })

  it("signs in and goes to the user's first area", async () => {
    vi.mocked(api).mockResolvedValue({ id: "u", mustChangePassword: false, permissions: ["MANAGE_TEA_REQUESTS"] })
    render(<LoginForm />)
    fill("sunil@example.com", "a-correct-password")
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/tea-shop"))
    expect(setMe).toHaveBeenCalled()
  })

  it("sends users with a temporary password to change it first", async () => {
    vi.mocked(api).mockResolvedValue({ id: "u", mustChangePassword: true, permissions: ["CREATE_TEA_REQUEST"] })
    render(<LoginForm />)
    fill("new@example.com", "temporary-password")
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/change-password"))
  })
})

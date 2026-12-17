// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const replace = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }))
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ me: { email: "nimal@example.com", mustChangePassword: true, permissions: [] }, refresh: vi.fn(async () => null) }),
}))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))

const { api } = await import("@/lib/api")
const { default: ChangePasswordPage } = await import("./page")

const fill = (next: string) => {
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "temporary-password-1" } })
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } })
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: next } })
  fireEvent.click(screen.getByRole("button", { name: "Change password" }))
}

beforeEach(() => {
  vi.mocked(api).mockReset()
})

describe("Change password", () => {
  it("names the word from the email to avoid, before sending anything", async () => {
    render(<ChangePasswordPage />)
    fill("Nimal-drinks-tea-2026")
    await waitFor(() => expect(screen.getByText('Must not contain "nimal" (from your email)')).toBeTruthy())
    expect(api).not.toHaveBeenCalled()
  })

  it("sends a password without the email name", async () => {
    vi.mocked(api).mockResolvedValue(undefined)
    render(<ChangePasswordPage />)
    fill("green tea at four o'clock")
    await waitFor(() => expect(api).toHaveBeenCalledWith("/auth/change-password", expect.objectContaining({ method: "POST" })))
  })
})

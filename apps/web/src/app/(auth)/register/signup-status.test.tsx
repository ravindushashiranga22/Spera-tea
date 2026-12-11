// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn() }))
const { ApiError, api } = await import("@/lib/api")
const { SIGNUP_STATUS_KEY, SignupStatus } = await import("./signup-status")
const KEY = "k".repeat(43)

beforeEach(() => {
  vi.mocked(api).mockReset()
  sessionStorage.setItem(SIGNUP_STATUS_KEY, KEY)
})

describe("SignupStatus", () => {
  it("waits while pending, asking only about its own key (in the body, not the URL)", async () => {
    vi.mocked(api).mockResolvedValue({ status: "PENDING" })
    render(<SignupStatus statusKey={KEY} onForget={() => {}} />)
    expect(screen.getByText("Request sent")).toBeTruthy()
    expect(screen.getByText(/updates by itself/)).toBeTruthy()
    expect(api).toHaveBeenCalledWith("/auth/register/status", { method: "POST", body: { token: KEY } })
    expect(sessionStorage.getItem(SIGNUP_STATUS_KEY)).toBe(KEY)
  })

  it("switches to 'approved' by itself and forgets the key", async () => {
    vi.mocked(api).mockResolvedValue({ status: "ACTIVE" })
    render(<SignupStatus statusKey={KEY} onForget={() => {}} />)
    expect(await screen.findByText("Your account is approved")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/login")
    expect(sessionStorage.getItem(SIGNUP_STATUS_KEY)).toBeNull()
  })

  it("shows a rejection, and an unknown key as not found", async () => {
    vi.mocked(api).mockResolvedValue({ status: "INACTIVE" })
    const { unmount } = render(<SignupStatus statusKey={KEY} onForget={() => {}} />)
    expect(await screen.findByText("Your request was not approved")).toBeTruthy()
    unmount()
    vi.mocked(api).mockRejectedValue(new ApiError(404, "NOT_FOUND", "Sign-up request not found."))
    render(<SignupStatus statusKey={KEY} onForget={() => {}} />)
    expect(await screen.findByText("Request not found")).toBeTruthy()
  })
})

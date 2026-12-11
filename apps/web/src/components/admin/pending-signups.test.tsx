// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ can: () => true }) }))
vi.mock("@/lib/realtime", () => ({ useRealtimeEvents: vi.fn() }))
const { PENDING_SIGNUPS_HREF, PendingSignupsBanner } = await import("./pending-signups")
const { notificationHref } = await import("@/components/notifications/notification-bell")

describe("pending sign-ups", () => {
  it("shows nothing when no account is waiting", () => {
    const { container } = render(<PendingSignupsBanner count={0} />)
    expect(container.textContent).toBe("")
  })

  it("tells the admin how many wait and links to the waiting list", () => {
    render(<PendingSignupsBanner count={2} />)
    expect(screen.getByRole("status").textContent).toContain("2 new accounts are waiting for your approval")
    expect(screen.getByRole("link", { name: "Review" }).getAttribute("href")).toBe(PENDING_SIGNUPS_HREF)
  })

  it("a sign-up notification opens the waiting list", () => {
    expect(notificationHref({ type: "ACCOUNT_REGISTERED" })).toBe("/admin/employees?status=PENDING")
    expect(notificationHref({ type: "REQUEST_CREATED" })).toBe("/tea-shop")
  })
})

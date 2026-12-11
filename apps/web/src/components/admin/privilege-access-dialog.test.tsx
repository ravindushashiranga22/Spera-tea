// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Role } from "@/lib/types"

const api = vi.fn()
vi.mock("@/lib/api", () => ({ api: (...a: unknown[]) => api(...a), ApiError: class extends Error {} }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const { PrivilegeAccessDialog } = await import("./privilege-access-dialog")

const role = (id: string, name: string, codes: Role["permissionCodes"]): Role => ({
  id, name, permissionCodes: codes, isActive: true, isSystem: false, selfRegistration: false, userCount: 2, updatedAt: "",
})
const roles = [role("r1", "Employee", ["CREATE_TEA_REQUEST", "VIEW_REPORTS"]), role("r2", "Tea Maker", ["ACCEPT_TEA_REQUEST"])]

describe("PrivilegeAccessDialog", () => {
  beforeEach(() => api.mockReset().mockResolvedValue({}))

  it("shows which roles hold the privilege and saves only the roles that changed", async () => {
    const onSaved = vi.fn()
    render(<PrivilegeAccessDialog code="VIEW_REPORTS" roles={roles} canGrant onClose={() => {}} onSaved={onSaved} />)
    expect(screen.getByText("View reports and dashboards")).toBeTruthy()
    const emp = screen.getByRole("switch", { name: "Employee has this privilege" })
    const tea = screen.getByRole("switch", { name: "Tea Maker has this privilege" })
    expect(emp.getAttribute("aria-checked")).toBe("true")
    expect(tea.getAttribute("aria-checked")).toBe("false")

    fireEvent.click(emp) // remove from Employee
    fireEvent.click(tea) // add to Tea Maker
    expect(screen.getByRole("status").textContent).toContain("2 role(s) change · affects 4 employee(s)")
    fireEvent.click(screen.getByRole("button", { name: "Save access" }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith("/roles/r1/permissions", { method: "PUT", body: { permissionCodes: ["CREATE_TEA_REQUEST"] } })
    expect(api).toHaveBeenCalledWith("/roles/r2/permissions", { method: "PUT", body: { permissionCodes: ["ACCEPT_TEA_REQUEST", "VIEW_REPORTS"] } })
  })

  it("is read-only when you don't hold the privilege", () => {
    render(<PrivilegeAccessDialog code="VIEW_REPORTS" roles={roles} canGrant={false} onClose={() => {}} onSaved={() => {}} />)
    for (const s of screen.getAllByRole("switch")) expect((s as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.innerHTML).not.toContain("VIEW_REPORTS")
  })
})

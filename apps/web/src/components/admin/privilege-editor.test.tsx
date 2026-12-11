// @vitest-environment jsdom
import { PERMISSION_CATALOG, PERMISSION_CODES, type PermissionCode } from "@spera-tea/shared"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PrivilegeEditor } from "./privilege-editor"

const descriptions = new Map(PERMISSION_CATALOG.map((p) => [p.code as string, p.description]))
const ALL = new Set<string>(PERMISSION_CODES)
const setup = (saved: PermissionCode[], held: Set<string> = ALL, onSave = vi.fn().mockResolvedValue(undefined)) => {
  const view = render(<PrivilegeEditor saved={saved} descriptions={descriptions} canEdit held={held} onSave={onSave} />)
  return { ...view, onSave }
}

describe("PrivilegeEditor", () => {
  it("shows plain-English names and no internal codes anywhere in the page", () => {
    const { container } = setup(["CREATE_TEA_REQUEST"])
    expect(screen.getByText("Submit tea requests")).toBeTruthy()
    expect(screen.getByText("Adjust role privileges")).toBeTruthy()
    for (const code of PERMISSION_CODES) expect(container.innerHTML).not.toContain(code)
  })

  it("tracks unsaved changes, saves the new set, and can discard", async () => {
    const { onSave } = setup(["CREATE_TEA_REQUEST"])
    fireEvent.click(screen.getByRole("switch", { name: /View reports and dashboards/ }))
    fireEvent.click(screen.getByRole("switch", { name: /Submit tea requests/ }))
    expect(screen.getByRole("status").textContent).toMatch(/1 added · 1 removed/)
    expect(screen.getByText("Will be added")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
    expect(onSave).toHaveBeenCalledWith(["VIEW_REPORTS"])

    const discard = screen.getByRole("button", { name: "Discard" }) as HTMLButtonElement
    await waitFor(() => expect(discard.disabled).toBe(false)) // disabled while saving
    fireEvent.click(discard)
    expect(screen.getByRole("status").textContent).toMatch(/No unsaved changes/)
  })

  it("enables or clears a whole section, and search narrows the list", () => {
    setup([])
    fireEvent.click(screen.getByRole("tab", { name: /Tea shop queue/ }))
    expect(screen.getAllByRole("switch")).toHaveLength(4)
    fireEvent.click(screen.getByRole("button", { name: "Enable all" }))
    expect(screen.getByText("4 of 4 on")).toBeTruthy()
    expect(screen.getByRole("tab", { name: /Tea shop queue/ }).textContent).toContain("4/4")
    fireEvent.click(screen.getByRole("button", { name: "Clear" }))
    expect(screen.getByText("0 of 4 on")).toBeTruthy()
    fireEvent.click(screen.getByRole("tab", { name: /All/ }))

    fireEvent.change(screen.getByLabelText("Search privileges"), { target: { value: "audit" } })
    expect(screen.getAllByRole("switch")).toHaveLength(1)
    expect(screen.getByText("View the audit log")).toBeTruthy()
  })

  it("locks privileges the editor does not hold", () => {
    setup([], new Set(["CREATE_TEA_REQUEST"]))
    expect((screen.getByRole("switch", { name: /Submit tea requests/ }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByRole("switch", { name: /Manage employees/ }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/15 locked/)).toBeTruthy()
  })
})

// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { TeaItem } from "@/lib/types"

/** The Add/Edit menu item dialog: picture upload and automatic translations (docs/menu-images.md). */

const ITEM: TeaItem = {
  id: "6b233e23219d6d3d5bfa11c2",
  name: "Milk Tea",
  nameI18n: { si: "කිරි තේ", ta: "பால் தேநீர்" },
  description: "With milk.",
  imageUrl: "/images/menu/milk-tea.png",
  isActive: true,
  isAvailable: true,
  maxQuantityPerRequest: 5,
  sortOrder: 1,
} as TeaItem

vi.mock("@/components/auth/auth-provider", () => ({ useAuth: () => ({ can: () => true }) }))
vi.mock("@/hooks/use-api", () => ({ useApi: () => ({ data: [ITEM], error: null, reload: vi.fn() }) }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/api", async (original) => ({ ...(await original<typeof import("@/lib/api")>()), api: vi.fn(), uploadMenuImage: vi.fn() }))

// The switches measure themselves; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const { api, uploadMenuImage } = await import("@/lib/api")
const { TeaMenuAdmin } = await import("./tea-menu-admin")

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })
const choose = (f: File) => fireEvent.change(screen.getByTestId("picture-input"), { target: { files: [f] } })
const putBody = () => (vi.mocked(api).mock.calls.find((c) => c[1]?.method === "PUT")?.[1] as { body: Record<string, unknown> }).body

beforeEach(() => {
  vi.mocked(api).mockReset().mockResolvedValue(ITEM)
  vi.mocked(uploadMenuImage).mockReset().mockResolvedValue("/api/menu-images/65f0a1b2c3d4e5f6a7b8c9d0")
  // jsdom cannot decode or draw pictures: stand-ins for the browser's shrinking step.
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1024, height: 768, close() {} })))
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never)
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, cb) {
    cb(new Blob([new Uint8Array(200)], { type: "image/webp" }))
  })
  URL.createObjectURL = vi.fn(() => "blob:preview")
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("Add menu item", () => {
  it("has a picture drop area and no image path or Sinhala/Tamil fields", () => {
    render(<TeaMenuAdmin />)
    fireEvent.click(screen.getByRole("button", { name: /New item/ }))
    expect(screen.getByText("Drag a picture here, or click to choose one")).toBeTruthy()
    expect(screen.getByText(/filled in automatically from the English/)).toBeTruthy()
    expect(screen.queryByLabelText("Image path")).toBeNull()
    expect(screen.queryByLabelText("Name in Sinhala")).toBeNull()
    expect(screen.queryByRole("button", { name: "Edit translations" })).toBeNull()
  })

  it("refuses other file types and files over 5 MB before reading them", async () => {
    render(<TeaMenuAdmin />)
    fireEvent.click(screen.getByRole("button", { name: /New item/ }))
    choose(file("cup.gif", "image/gif"))
    expect((await screen.findByRole("alert")).textContent).toBe("Use a PNG, JPEG or WebP picture.")
    choose(file("big.png", "image/png", 5_000_001))
    expect((await screen.findByRole("alert")).textContent).toBe("The picture is larger than 5 MB. Choose a smaller one.")
    expect(createImageBitmap).not.toHaveBeenCalled()
  })

  it("shrinks, previews and uploads a picture on save, then saves its address", async () => {
    render(<TeaMenuAdmin />)
    fireEvent.click(screen.getByRole("button", { name: /New item/ }))
    fireEvent.change(screen.getByLabelText("Name (English)"), { target: { value: "Iced Cocoa" } })
    choose(file("cocoa.jpg", "image/jpeg"))
    expect(((await screen.findByAltText("Picture preview")) as HTMLImageElement).src).toBe("blob:preview")
    expect(uploadMenuImage).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(api).toHaveBeenCalledWith("/tea-items", expect.objectContaining({ method: "POST" })))
    const uploaded = vi.mocked(uploadMenuImage).mock.calls[0]![0]
    expect(uploaded.type).toBe("image/webp")
    const body = (vi.mocked(api).mock.calls[0]![1] as { body: Record<string, unknown> }).body
    expect(body).toMatchObject({ name: "Iced Cocoa", imageUrl: "/api/menu-images/65f0a1b2c3d4e5f6a7b8c9d0" })
    expect(body).not.toHaveProperty("nameI18n")
  })
})

describe("Edit menu item", () => {
  const openEdit = () => {
    render(<TeaMenuAdmin />)
    fireEvent.click(screen.getByRole("button", { name: "Edit" }))
  }

  it("shows the saved picture and keeps it, and sends no translations when none were touched", async () => {
    openEdit()
    expect((screen.getByAltText("Picture preview") as HTMLImageElement).getAttribute("src")).toBe("/images/menu/milk-tea.png")
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(putBody()).toBeTruthy())
    expect(putBody()).not.toHaveProperty("imageUrl")
    expect(putBody()).not.toHaveProperty("nameI18n")
    expect(putBody()).not.toHaveProperty("descriptionI18n")
  })

  it("Remove clears the picture", async () => {
    openEdit()
    fireEvent.click(screen.getByRole("button", { name: "Remove" }))
    expect(screen.getByText("Drag a picture here, or click to choose one")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(putBody()).toMatchObject({ imageUrl: null }))
  })

  it("a corrected translation is sent from behind Edit translations", async () => {
    openEdit()
    expect(screen.queryByLabelText("Name in Tamil")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Edit translations" }))
    const ta = screen.getByLabelText("Name in Tamil") as HTMLInputElement
    expect(ta.value).toBe("பால் தேநீர்")
    fireEvent.change(ta, { target: { value: "பால் டீ" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(putBody()).toMatchObject({ nameI18n: { si: "කිරි තේ", ta: "பால் டீ" } }))
    expect(putBody()).not.toHaveProperty("descriptionI18n")
  })

  it("an upload refused by the server is shown next to the picture and nothing is saved", async () => {
    vi.mocked(uploadMenuImage).mockRejectedValue(new Error("Send a PNG, JPEG or WebP picture."))
    openEdit()
    fireEvent.click(screen.getByRole("button", { name: "Change" }))
    choose(file("x.png", "image/png"))
    await screen.findByAltText("Picture preview")
    await waitFor(() => expect((screen.getByAltText("Picture preview") as HTMLImageElement).src).toBe("blob:preview"))
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect((await screen.findByRole("alert")).textContent).toBe("Send a PNG, JPEG or WebP picture.")
    expect(putBody).toThrow()
  })
})

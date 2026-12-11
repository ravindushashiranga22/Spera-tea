import { REQUEST_STATUSES } from "@spera-tea/shared"
import { describe, expect, it } from "vitest"
import { dictionaries } from "@/i18n/dictionaries"
import { handledBy, itemsSummary } from "./request-status"

describe("request status display", () => {
  it("has a label for every status the API can return, in every language", () => {
    for (const t of Object.values(dictionaries)) for (const s of REQUEST_STATUSES) expect(t.status[s]).toBeTruthy()
  })

  it("summarises items as quantity × name", () => {
    expect(itemsSummary([{ name: "Milk Tea", quantity: 2 }, { name: "Coffee", quantity: 1 }])).toBe("2 × Milk Tea, 1 × Coffee")
    expect(itemsSummary([{ name: "Milk Tea", nameI18n: { si: "කිරි තේ" }, quantity: 2 }], (i) => i.nameI18n?.si ?? i.name)).toBe("2 × කිරි තේ")
  })

  it("names the tea maker who accepted, or who rejected", () => {
    const by = (fullName: string) => ({ fullName })
    expect(handledBy({ assignedTo: by("Sunil"), statusHistory: [] })).toBe("Sunil")
    expect(handledBy({ statusHistory: [{ to: "PENDING", by: by("Emp") }, { to: "REJECTED", by: by("Ravi") }] })).toBe("Ravi")
    expect(handledBy({ statusHistory: [{ to: "PENDING", by: by("Emp") }, { to: "CANCELLED", by: by("Emp") }] })).toBeUndefined()
  })
})

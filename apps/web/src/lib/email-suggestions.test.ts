import { describe, expect, it } from "vitest"
import { emailCandidates, nameParts, usernameCandidates } from "./email-suggestions"

const fixed = () => 0.5 // 10 + floor(0.5 * 90) = 55

describe("email suggestions", () => {
  it("prefers the first name, then first.last and first + initial", () => {
    expect(emailCandidates("Kamal Perera", fixed).slice(0, 3)).toEqual(["kamal@local.com", "kamal.perera@local.com", "kamalp@local.com"])
  })

  it("handles single names, extra spaces, capitals, accents and symbols", () => {
    expect(emailCandidates("  KASUN  ", fixed)[0]).toBe("kasun@local.com")
    expect(nameParts("  Dr. José  O'Neil-Silva!! 3rd ")).toEqual(["dr", "jose", "o", "neil", "silva", "rd"])
    expect(usernameCandidates("Ánne-Marie", fixed).slice(0, 2)).toEqual(["anne", "anne.marie"])
  })

  it("skips middle names and keeps parts short", () => {
    const [, full] = usernameCandidates("Kamal Nuwan Bandara Perera", fixed)
    expect(full).toBe("kamal.perera")
    expect(usernameCandidates("A".repeat(60))[0]).toHaveLength(20)
  })

  it("adds distinct 2-digit numbers as later fallbacks", () => {
    const seq = [0.1, 0.1, 0.9]
    // 0.1 -> 19, 0.1 again -> 19 is taken so it steps to 20, 0.9 -> 91
    expect(usernameCandidates("Kasun", () => seq.shift() ?? 0.3).slice(1)).toEqual(["kasun19", "kasun20", "kasun91"])
    // A random source that always repeats still ends, with distinct numbers.
    expect(usernameCandidates("Kasun", fixed).slice(1)).toEqual(["kasun55", "kasun56", "kasun57"])
    expect(new Set(usernameCandidates("Kamal Perera")).size).toBe(6)
  })

  it("gives nothing for a name without letters", () => {
    expect(emailCandidates("123 !!")).toEqual([])
    expect(emailCandidates("")).toEqual([])
  })
})

describe("EmailSuggester", () => {
  it("fills from the name, clears with it, and stops once the person types their own", async () => {
    const { EmailSuggester } = await import("./email-suggestions")
    const s = new EmailSuggester(fixed)
    expect(s.nameChanged("Kamal Perera")).toBe("kamal@local.com")
    expect(s.nameChanged("")).toBe("")
    expect(s.nameChanged("Kamal Perera")).toBe("kamal@local.com")
    s.emailTyped("me@company.lk")
    expect(s.nameChanged("Kamal Silva")).toBeNull()
    expect(s.isAuto).toBe(false)
    s.emailTyped("") // cleared: suggestions resume
    expect(s.nameChanged("Kamal Silva")).toBe("kamal@local.com")
  })

  it("'Suggest another' cycles the variations and takes the field back", async () => {
    const { EmailSuggester } = await import("./email-suggestions")
    const s = new EmailSuggester(fixed)
    expect(s.next()).toBeNull()
    s.nameChanged("Kamal Perera")
    s.emailTyped("mine@x.com")
    expect(s.next()).toBe("kamal.perera@local.com")
    expect(s.isAuto).toBe(true)
    expect(s.next()).toBe("kamalp@local.com")
    for (let i = 0; i < 4; i++) s.next()
    expect(s.next()).toBe("kamal.perera@local.com") // wrapped round past kamal@
  })
})

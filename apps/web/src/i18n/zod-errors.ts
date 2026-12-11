import type { z } from "zod"
import type { Dictionary } from "./dictionaries"

/** Localised default messages for form checks that have no message of their own. */
export function zodErrorMap(t: Dictionary): z.core.$ZodErrorMap {
  return (issue) => {
    const v = t.validation
    switch (issue.code) {
      case "too_small":
        if (issue.origin === "string") return Number(issue.minimum) <= 1 ? v.required : v.minChars(Number(issue.minimum))
        if (issue.origin === "array") return v.minItems(Number(issue.minimum))
        return v.minNumber(Number(issue.minimum))
      case "too_big":
        if (issue.origin === "string") return v.maxChars(Number(issue.maximum))
        if (issue.origin === "array") return v.maxItems(Number(issue.maximum))
        return v.maxNumber(Number(issue.maximum))
      case "invalid_format":
        return issue.format === "email" ? v.email : v.invalid
      case "invalid_type":
        return issue.input === undefined || issue.input === null || issue.input === "" ? v.required : v.invalid
      default:
        return undefined
    }
  }
}

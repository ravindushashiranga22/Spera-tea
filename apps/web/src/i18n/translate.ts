import { ApiError } from "@/lib/api"
import { type Dictionary, dictionaries } from "./dictionaries"

/** A message from a shared form rule or the server, in the current language when we know it. */
export function translateMessage(t: Dictionary, message: string | undefined): string | undefined {
  if (!message) return message
  const known = t.validation.known[message]
  if (known) return known
  if (message === "Passwords do not match") return t.validation.passwordsMismatch
  if (message === "Enter a number") return t.validation.enterNumber
  if (message === "Whole numbers only") return t.validation.wholeNumbers
  const atLeast = /^At least (\d+)$/.exec(message)
  if (atLeast) return t.validation.minNumber(Number(atLeast[1]))
  const atMost = /^At most (\d+)$/.exec(message)
  if (atMost) return t.validation.maxNumber(Number(atMost[1]))
  const min = /^Use at least (\d+) characters$/.exec(message)
  if (min) return t.validation.minChars(Number(min[1]))
  return message
}

/** What to tell the user about a failed API call. */
export function apiErrorMessage(t: Dictionary, err: unknown): string {
  if (err instanceof ApiError) {
    const known = t.validation.known[err.message]
    if (known) return known
    if (err.code === "NETWORK_ERROR") return t.errors.network!
    // The server's English text is specific; in other languages use the localised text for its error code.
    if (t.common.langCode !== "en" && t.errors[err.code]) return t.errors[err.code]!
    return err.message
  }
  return t.common.somethingWrong
}

let active: Dictionary | null = null
/** The provider keeps this in step with the chosen language, for helpers called outside components. */
export const setActiveDictionary = (t: Dictionary) => {
  active = t
}
export const activeDictionary = (): Dictionary => active ?? dictionaries.en

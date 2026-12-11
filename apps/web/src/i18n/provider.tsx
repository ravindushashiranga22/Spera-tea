"use client"

import { DEFAULT_LANGUAGE, type Language, getLocalizedText, isLanguage, type LocalizedExtras } from "@spera-tea/shared"
import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react"
import { z } from "zod"
import { useAuth } from "@/components/auth/auth-provider"
import { api } from "@/lib/api"
import { type Dictionary, dictionaries } from "./dictionaries"
import { setActiveDictionary } from "./translate"
import { zodErrorMap } from "./zod-errors"

const STORAGE_KEY = "spera:lang"
/** Set when the language was changed while signed out, so it is saved to the profile after sign-in. */
const PENDING_KEY = "spera:lang-pending"
const EVENT = "spera:lang-change"

function readStored(): Language {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return isLanguage(v) ? v : DEFAULT_LANGUAGE
  } catch {
    return DEFAULT_LANGUAGE
  }
}

function writeStored(lang: Language, pending: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, lang)
    if (pending) localStorage.setItem(PENDING_KEY, "1")
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Private mode: the choice still applies to this tab through the event below.
  }
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && onChange()
  window.addEventListener(EVENT, onChange)
  window.addEventListener("storage", onStorage)
  return () => {
    window.removeEventListener(EVENT, onChange)
    window.removeEventListener("storage", onStorage)
  }
}

interface I18nState {
  lang: Language
  t: Dictionary
  setLanguage: (lang: Language) => void
  /** Admin-entered text (menu items, departments) in the current language, falling back to English. */
  localized: (base: string | undefined | null, extras?: LocalizedExtras | null) => string
  /** Locale for dates and numbers. */
  locale: string
}

const I18nContext = createContext<I18nState | null>(null)
const LOCALES: Record<Language, string> = { en: "en-GB", si: "si-LK", ta: "ta-LK" }

/**
 * App-wide language for every user and role. Kept per browser in localStorage and, when signed in, on the
 * user's profile (so it follows them to other devices and is used for their notifications).
 */
export function I18nProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribe, readStored, () => DEFAULT_LANGUAGE)
  const { me, setMe } = useAuth()

  // After sign-in: a choice made on the sign-in page wins and is saved; otherwise the profile's language applies.
  useEffect(() => {
    if (!me) return
    let pending = false
    try {
      pending = localStorage.getItem(PENDING_KEY) === "1"
    } catch {}
    const stored = readStored()
    if (pending) {
      writeStored(stored, false)
      if (stored !== me.preferredLanguage) {
        api("/auth/me/preferences", { method: "PUT", body: { preferredLanguage: stored } }).catch(() => {})
      }
    } else if (me.preferredLanguage !== stored) {
      writeStored(me.preferredLanguage, false)
    }
  }, [me])

  useEffect(() => {
    document.documentElement.lang = lang
    setActiveDictionary(dictionaries[lang])
    z.config({ customError: zodErrorMap(dictionaries[lang]) })
  }, [lang])

  const setLanguage = useCallback(
    (next: Language) => {
      writeStored(next, !me)
      if (me && me.preferredLanguage !== next) {
        setMe({ ...me, preferredLanguage: next })
        api("/auth/me/preferences", { method: "PUT", body: { preferredLanguage: next } }).catch(() => {})
      }
    },
    [me, setMe],
  )

  const value = useMemo<I18nState>(
    () => ({
      lang,
      t: dictionaries[lang],
      setLanguage,
      localized: (base, extras) => getLocalizedText(base, extras, lang),
      locale: LOCALES[lang],
    }),
    [lang, setLanguage],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** Outside the provider (isolated component tests) everything renders in English. */
const FALLBACK: I18nState = {
  lang: DEFAULT_LANGUAGE,
  t: dictionaries[DEFAULT_LANGUAGE],
  setLanguage: () => {},
  localized: (base, extras) => getLocalizedText(base, extras, DEFAULT_LANGUAGE),
  locale: LOCALES[DEFAULT_LANGUAGE],
}

export function useI18n(): I18nState {
  return useContext(I18nContext) ?? FALLBACK
}

/** The dictionary for the current language: `const t = useT(); t.common.save`. */
export const useT = (): Dictionary => useI18n().t

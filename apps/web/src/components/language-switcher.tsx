"use client"

import { LANGUAGE_NAMES, LANGUAGES, type Language } from "@spera-tea/shared"
import { Check, Languages } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useI18n } from "@/i18n/provider"
import { cn } from "@/lib/utils"

const SHORT: Record<Language, string> = { en: "EN", si: "සිං", ta: "த" }

/** Header language menu, for every user and role. */
export function LanguageSwitcher() {
  const { lang, setLanguage, t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="min-w-11 gap-1.5 px-2" aria-label={t.nav.changeLanguage} title={t.common.language}>
          <Languages className="size-4" aria-hidden />
          <span className="text-xs font-medium">{SHORT[lang]}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>{t.common.language}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {LANGUAGES.map((l) => (
          <DropdownMenuItem key={l} lang={l} onSelect={() => setLanguage(l)} aria-current={l === lang ? "true" : undefined}>
            <Check className={cn("size-4", l !== lang && "invisible")} aria-hidden />
            {LANGUAGE_NAMES[l]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** "EN | සිංහල | தமிழ்" segmented switch for the sign-in and sign-up pages. */
export function LanguageTabs({ className }: { className?: string }) {
  const { lang, setLanguage, t } = useI18n()
  return (
    <div role="radiogroup" aria-label={t.common.language} className={cn("flex w-fit gap-1 rounded-lg border bg-muted/40 p-1", className)}>
      {LANGUAGES.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          lang={l}
          aria-checked={l === lang}
          onClick={() => setLanguage(l)}
          className={cn(
            "min-h-11 min-w-11 rounded-md px-3 py-2 text-sm leading-normal sm:min-h-0 sm:px-2.5 sm:py-1 sm:text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            l === lang ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l === "en" ? "EN" : LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  )
}

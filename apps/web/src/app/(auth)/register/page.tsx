import type { Metadata } from "next"
import { ThemeToggle } from "@/components/theme-toggle"
import { RegisterForm } from "./register-form"
import { LanguageTabs } from "@/components/language-switcher"

export const metadata: Metadata = { title: "Create account" }

export default function RegisterPage() {
  return (
    <main className="relative flex min-h-svh items-center justify-center bg-muted/40 p-4 pt-20 sm:pt-4">
      <div className="absolute top-3 right-3 flex items-center gap-2">
        <LanguageTabs />
        <ThemeToggle />
      </div>
      <RegisterForm />
    </main>
  )
}

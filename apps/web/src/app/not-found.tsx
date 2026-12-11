"use client"

import Link from "next/link"
import { useT } from "@/i18n/provider"

export default function NotFound() {
  const t = useT()
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-semibold">{t.states.notFound}</h1>
      <Link href="/" className="inline-flex min-h-11 items-center px-2 text-sm underline underline-offset-4">
        {t.states.goHome}
      </Link>
    </main>
  )
}

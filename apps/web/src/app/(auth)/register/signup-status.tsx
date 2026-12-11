"use client"

import type { RegistrationStatus } from "@spera-tea/shared"
import { CircleCheck, CircleX, Clock, Loader2 } from "lucide-react"
import Link from "next/link"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardFooter, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { ApiError, api } from "@/lib/api"
import { useT } from "@/i18n/provider"

/** sessionStorage key: only this browser tab can follow the request, and only until the tab closes. */
export const SIGNUP_STATUS_KEY = "spera:signup-status-key"
export const POLL_MS = 5000

type Shown = RegistrationStatus["status"] | "UNKNOWN"

/**
 * "Request sent", kept up to date: checks every few seconds (while the tab is visible) whether an
 * administrator approved or rejected the account, and switches screens by itself.
 */
export function SignupStatus({ statusKey, onForget }: { statusKey: string; onForget: () => void }) {
  const t = useT()
  const [status, setStatus] = useState<Shown>("PENDING")

  useEffect(() => {
    if (status !== "PENDING") return
    let stopped = false
    const check = async () => {
      if (document.visibilityState !== "visible") return
      try {
        const res = await api<RegistrationStatus>("/auth/register/status", { method: "POST", body: { token: statusKey } })
        if (!stopped) setStatus(res.status)
      } catch (err) {
        // Unknown key (e.g. the account was removed): stop following. Network hiccups: try again next tick.
        if (!stopped && err instanceof ApiError && (err.status === 404 || err.status === 400)) setStatus("UNKNOWN")
      }
    }
    void check()
    const timer = setInterval(check, POLL_MS)
    document.addEventListener("visibilitychange", check)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, [status, statusKey])

  // Decided: the key has done its job.
  useEffect(() => {
    if (status !== "PENDING") sessionStorage.removeItem(SIGNUP_STATUS_KEY)
  }, [status])

  const signInButton = (primary: boolean) => (
    <Button asChild variant={primary ? "default" : "outline"}>
      <Link href="/login" onClick={onForget}>
        {t.auth.goToSignIn}
      </Link>
    </Button>
  )

  if (status === "ACTIVE") {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <CircleCheck className="mx-auto mb-2 size-10 text-emerald-600 dark:text-emerald-400" aria-hidden />
          <CardTitle className="text-xl">{t.auth.approvedTitle}</CardTitle>
          <CardDescription role="status">{t.auth.approvedText}</CardDescription>
        </CardHeader>
        <CardFooter className="justify-center">{signInButton(true)}</CardFooter>
      </Card>
    )
  }

  if (status === "INACTIVE" || status === "UNKNOWN") {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <CircleX className="mx-auto mb-2 size-10 text-destructive" aria-hidden />
          <CardTitle className="text-xl">{status === "INACTIVE" ? t.auth.declinedTitle : t.auth.notFoundTitle}</CardTitle>
          <CardDescription role="status">
            {status === "INACTIVE" ? t.auth.declinedText : t.auth.notFoundText}
          </CardDescription>
        </CardHeader>
        <CardFooter className="justify-center">{signInButton(false)}</CardFooter>
      </Card>
    )
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="items-center text-center">
        <Clock className="mx-auto mb-2 size-10 text-amber-600 dark:text-amber-400" aria-hidden />
        <CardTitle className="text-xl">{t.auth.sentTitle}</CardTitle>
        <CardDescription>
          {t.auth.sentText}
        </CardDescription>
        <p role="status" className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" aria-hidden />
          {t.auth.waiting}
        </p>
      </CardHeader>
      <CardFooter className="justify-center">{signInButton(false)}</CardFooter>
    </Card>
  )
}

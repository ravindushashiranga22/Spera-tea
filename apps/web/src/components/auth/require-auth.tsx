"use client"

import { usePathname, useRouter } from "next/navigation"
import { useEffect } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/provider"
import { useAuth } from "./auth-provider"

/**
 * Client-side gate for signed-in pages. This is a usability feature, not security: every API call is
 * authorised on the server, so a user who bypasses this sees nothing they are not allowed to see.
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth()
  const t = useT()
  const router = useRouter()
  const pathname = usePathname()

  const mustChange = !!me?.mustChangePassword && pathname !== "/change-password"

  useEffect(() => {
    if (loading) return
    if (!me) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
    else if (mustChange) router.replace("/change-password")
  }, [loading, me, mustChange, pathname, router])

  if (loading || !me || mustChange) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6" aria-busy="true" aria-label={t.common.loading}>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }
  return <>{children}</>
}

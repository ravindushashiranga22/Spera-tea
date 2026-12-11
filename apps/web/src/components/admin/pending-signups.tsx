"use client"

import type { NotificationEvent } from "@spera-tea/shared"
import { UserPlus } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { Button } from "@/components/ui/button"
import { useApi } from "@/hooks/use-api"
import { useRealtimeEvents } from "@/lib/realtime"
import type { Employee, Paginated } from "@/lib/types"
import { useT } from "@/i18n/provider"

export const PENDING_SIGNUPS_HREF = "/admin/employees?status=PENDING"

const CHANGED = "spera:pending-signups-changed"

/** Call after approving or rejecting, so every counter (menu badge, banners) refreshes at once. */
export function announcePendingSignupsChanged(): void {
  window.dispatchEvent(new Event(CHANGED))
}

/**
 * How many self-registered accounts wait for approval. Only for people who can manage employees (the API
 * enforces that too); refreshes live when someone signs up.
 */
export function usePendingSignups(): { count: number; reload: () => void } {
  const { can } = useAuth()
  const pending = useApi<Paginated<Employee>>(can("MANAGE_EMPLOYEES") ? "/employees?status=PENDING&pageSize=1" : null)
  useRealtimeEvents({
    onNotification: ({ notification }: NotificationEvent) => {
      if (notification.type === "ACCOUNT_REGISTERED") pending.reload()
    },
    onResync: pending.reload,
  })
  const { reload } = pending
  useEffect(() => {
    window.addEventListener(CHANGED, reload)
    return () => window.removeEventListener(CHANGED, reload)
  }, [reload])
  return { count: pending.data?.total ?? 0, reload: pending.reload }
}

/** "N new accounts are waiting for your approval" with a link to review them. Renders nothing when none. */
export function PendingSignupsBanner({ count, action }: { count: number; action?: React.ReactNode }) {
  const t = useT()
  if (count <= 0) return null
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <UserPlus className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">{t.notify.pendingBanner(count)}</span>
      {action ?? (
        <Button size="sm" variant="outline" asChild>
          <Link href={PENDING_SIGNUPS_HREF}>{t.notify.review}</Link>
        </Button>
      )}
    </div>
  )
}

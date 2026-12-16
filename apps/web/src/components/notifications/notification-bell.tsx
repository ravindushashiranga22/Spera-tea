"use client"

import type { NotificationDto, NotificationEvent } from "@spera-tea/shared"
import { Bell, BellOff, CheckCheck, Volume2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { useRealtimeEvents, useRealtimeStatus } from "@/lib/realtime"
import type { SystemSettings } from "@/lib/settings"
import { playChime, setSoundEnabled, soundPreference, unlockSound } from "@/lib/sound"
import type { Paginated } from "@/lib/types"
import { cn } from "@/lib/utils"
import type { Dictionary } from "@/i18n/dictionaries"
import { useI18n, useT } from "@/i18n/provider"
import { activeDictionary } from "@/i18n/translate"
import { formatDate } from "@/i18n/dates"

/** Notifications worth a sound: a new or due order for the tea shop, and "your tea is ready" for employees. */
export const isUrgent = (n: Pick<NotificationDto, "type" | "status">) =>
  n.type === "REQUEST_CREATED" || n.type === "REQUEST_DUE" || n.status === "READY"

/** Where clicking a notification takes you. */
/** Where a notification leads; a new or due order opens that order on the board (and marks it seen). */
export const notificationHref = (n: Pick<NotificationDto, "type" | "requestId">) =>
  n.type === "REQUEST_CREATED" || n.type === "REQUEST_DUE"
    ? n.requestId
      ? `/tea-shop?order=${encodeURIComponent(n.requestId)}`
      : "/tea-shop"
    : n.type === "ACCOUNT_REGISTERED"
      ? "/admin/employees?status=PENDING"
      : "/dashboard"

function ago(iso: string, t: Dictionary, locale: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (mins < 1) return t.time.justNow
  if (mins < 60) return t.time.minutesAgo(mins)
  const hours = Math.round(mins / 60)
  return hours < 24 ? t.time.hoursAgo(hours) : formatDate(new Date(iso), locale)
}

export function NotificationBell() {
  const router = useRouter()
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const settings = useApi<SystemSettings>("/settings")
  // Rendered only on the client (inside RequireAuth), so reading localStorage here is safe.
  const [preference, setPreference] = useState(soundPreference)
  const sound = preference ?? settings.data?.notificationSoundDefault ?? true
  const unread = useApi<{ count: number }>("/notifications/unread-count")
  const list = useApi<Paginated<NotificationDto>>(open ? "/notifications?pageSize=10" : null)
  const count = unread.data?.count ?? 0

  useEffect(() => {
    // Browsers only allow audio after a user gesture; unlock it on the first one.
    window.addEventListener("pointerdown", unlockSound, { once: true })
    window.addEventListener("keydown", unlockSound, { once: true })
    return () => {
      window.removeEventListener("pointerdown", unlockSound)
      window.removeEventListener("keydown", unlockSound)
    }
  }, [])

  useRealtimeEvents({
    onNotification: ({ notification: n }: NotificationEvent) => {
      unread.reload()
      if (open) list.reload()
      if (isUrgent(n) && sound) playChime()
      toast(n.title, {
        description: n.body,
        action: { label: activeDictionary().notify.view, onClick: () => router.push(notificationHref(n)) },
      })
    },
    onResync: unread.reload,
  })

  const openOne = async (n: NotificationDto) => {
    if (!n.readAt) {
      await api(`/notifications/${n.id}/read`, { method: "PATCH" }).catch(() => undefined)
      unread.reload()
      list.reload()
    }
    router.push(notificationHref(n))
  }
  const readAll = async () => {
    await api("/notifications/read-all", { method: "PATCH" }).catch(() => undefined)
    unread.reload()
    list.reload()
  }
  const toggleSound = () => {
    const next = !sound
    setPreference(next)
    setSoundEnabled(next)
    if (next) {
      unlockSound()
      playChime()
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={count ? t.notify.unread(count) : t.notify.notifications}>
          <Bell />
          {count > 0 && (
            <span className="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-none font-medium text-white dark:text-background">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>{t.notify.notifications}</span>
          <span className="flex gap-1">
            <Button variant="ghost" size="icon" className="size-7" onClick={toggleSound} aria-label={sound ? t.notify.soundOff : t.notify.soundOn} title={sound ? t.notify.soundIsOn : t.notify.soundIsOff}>
              {sound ? <Volume2 /> : <BellOff />}
            </Button>
            <Button variant="ghost" size="icon" className="size-7" onClick={readAll} disabled={count === 0} aria-label={t.notify.markAllRead} title={t.notify.markAllRead}>
              <CheckCheck />
            </Button>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!list.data && list.loading && <p className="px-2 py-3 text-sm text-muted-foreground">{t.notify.loading}</p>}
        {list.error && <p className="px-2 py-3 text-sm text-destructive">{t.notify.loadFailed}</p>}
        {list.data?.items.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{t.notify.caughtUp}</p>}
        {list.data?.items.map((n) => (
          <DropdownMenuItem key={n.id} onSelect={() => void openOne(n)} className="flex flex-col items-start gap-0.5">
            <span className={cn("flex w-full items-center gap-2 text-sm", !n.readAt && "font-medium")}>
              {!n.readAt && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label={t.notify.unreadDot} />}
              <span className="min-w-0 flex-1 break-words">{n.title}</span>
            </span>
            {n.body && <span className="w-full text-xs break-words text-muted-foreground">{n.body}</span>}
            <span className="text-xs text-muted-foreground">{ago(n.createdAt, t, locale)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Shown only while the live connection is down; lists keep refreshing slowly in the meantime. */
export function ConnectionStatus() {
  const status = useRealtimeStatus()
  const t = useT()
  const [show, setShow] = useState(false)
  // Avoid flashing "Reconnecting" during the first connect or a brief blip.
  useEffect(() => {
    if (status === "live") return
    const t = setTimeout(() => setShow(true), 3_000)
    return () => {
      clearTimeout(t)
      setShow(false)
    }
  }, [status])
  if (!show || status === "live") return null
  return (
    <span role="status" className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      <span className="size-1.5 animate-pulse rounded-full bg-amber-500" aria-hidden />
      {t.notify.reconnecting}
    </span>
  )
}

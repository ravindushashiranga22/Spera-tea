"use client"

import {
  REALTIME_EVENTS,
  SOCKET_ERRORS,
  SOCKET_PATH,
  isNotificationEvent,
  isTeaRequestEvent,
  type NotificationEvent,
  type TeaRequestEvent,
} from "@spera-tea/shared"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { io } from "socket.io-client"
import { useAuth } from "@/components/auth/auth-provider"
import { api } from "@/lib/api"

/**
 * Set when the API runs on another domain than this app (e.g. web on Vercel, API on Render): the live
 * connection then goes straight there, authenticated with a single-use ticket, because hosting proxies
 * often cannot pass WebSockets through. Unset: same-origin through this app's /socket.io proxy.
 */
const REALTIME_ORIGIN = process.env.NEXT_PUBLIC_REALTIME_ORIGIN?.replace(/\/+$/, "") || null

export type RealtimeStatus = "connecting" | "live" | "offline"

export interface RealtimeListener {
  onRequest?: (event: TeaRequestEvent) => void
  onNotification?: (event: NotificationEvent) => void
  /** (Re)connected: events may have been missed, so re-read from the API. */
  onResync?: () => void
}

interface RealtimeState {
  status: RealtimeStatus
  subscribe: (listener: RealtimeListener) => () => void
}

const RealtimeContext = createContext<RealtimeState | null>(null)

/** Remembers recent event ids so a duplicate delivery is handled once. */
export function createDeduper(limit = 500) {
  const seen = new Set<string>()
  return (id: string) => {
    if (seen.has(id)) return false
    seen.add(id)
    if (seen.size > limit) seen.delete(seen.values().next().value!)
    return true
  }
}

const RETRY_AFTER_REFUSAL_MS = 5_000

/**
 * One Socket.IO connection per signed-in tab. Events are only hints: listeners re-read through the API,
 * which enforces permissions. The server decides which events this user receives.
 */
export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { me, refresh } = useAuth()
  const [status, setStatus] = useState<RealtimeStatus>("connecting")
  const listeners = useRef(new Set<RealtimeListener>())
  const userId = me?.id
  const blocked = !me || me.mustChangePassword

  useEffect(() => {
    if (blocked) return
    const fresh = createDeduper()
    const each = (fn: (l: RealtimeListener) => void) => listeners.current.forEach(fn)
    let retry: ReturnType<typeof setTimeout> | undefined
    let closed = false

    const socket = REALTIME_ORIGIN
      ? // Direct to the API: a fresh ticket for every (re)connection attempt; no cookies cross domains.
        io(REALTIME_ORIGIN, {
          path: SOCKET_PATH,
          withCredentials: false,
          auth: (cb) => {
            api<{ ticket: string }>("/realtime/ticket", { method: "POST" })
              .then((r) => cb({ ticket: r.ticket }))
              .catch(() => cb({}))
          },
        })
      : // Same origin: the app proxies /socket.io to the API, so the HttpOnly session cookie is sent.
        io({ path: SOCKET_PATH, addTrailingSlash: false, withCredentials: true })

    /** Refused or dropped by the server: check the session (signs out if it ended), then try again. */
    const recheck = () => {
      void refresh()
        .then((stillSignedIn) => {
          if (stillSignedIn && !stillSignedIn.mustChangePassword && !closed) {
            retry = setTimeout(() => socket.connect(), RETRY_AFTER_REFUSAL_MS)
          }
        })
        .catch(() => {
          if (!closed) retry = setTimeout(() => socket.connect(), RETRY_AFTER_REFUSAL_MS)
        })
    }

    socket.on("connect", () => {
      setStatus("live")
      each((l) => l.onResync?.())
    })
    socket.on("disconnect", (reason) => {
      setStatus("offline")
      // The server only drops a socket when access changed (signed out, deactivated, password reset).
      if (reason === "io server disconnect") recheck()
    })
    socket.on("connect_error", (err) => {
      setStatus("offline")
      // Network errors retry on their own; a refusal by the server does not.
      if (!socket.active) {
        if (err.message === SOCKET_ERRORS.passwordChangeRequired) return
        recheck()
      }
    })
    // Payloads are checked before use; anything malformed is ignored.
    const onRequest = (e: unknown) => isTeaRequestEvent(e) && fresh(e.eventId) && each((l) => l.onRequest?.(e))
    socket.on(REALTIME_EVENTS.requestCreated, onRequest)
    socket.on(REALTIME_EVENTS.requestUpdated, onRequest)
    // "Seen" receipts: the requester's screen turns from Unseen to Seen without a status change.
    socket.on(REALTIME_EVENTS.requestSeen, onRequest)
    socket.on(REALTIME_EVENTS.notificationCreated, (e: unknown) => isNotificationEvent(e) && fresh(e.eventId) && each((l) => l.onNotification?.(e)))

    return () => {
      closed = true
      clearTimeout(retry)
      socket.removeAllListeners()
      socket.disconnect()
      setStatus("connecting")
    }
  }, [blocked, userId, refresh])

  const subscribe = useCallback((l: RealtimeListener) => {
    listeners.current.add(l)
    return () => void listeners.current.delete(l)
  }, [])
  const value = useMemo(() => ({ status, subscribe }), [status, subscribe])

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}

function useRealtime(): RealtimeState {
  const ctx = useContext(RealtimeContext)
  if (!ctx) throw new Error("useRealtime must be used inside <RealtimeProvider>")
  return ctx
}

export const useRealtimeStatus = () => useRealtime().status

/** Subscribes to real-time events; the latest callbacks are always used. */
export function useRealtimeEvents(listener: RealtimeListener) {
  const { subscribe } = useRealtime()
  const latest = useRef(listener)
  useEffect(() => {
    latest.current = listener
  })
  useEffect(
    () =>
      subscribe({
        onRequest: (e) => latest.current.onRequest?.(e),
        onNotification: (e) => latest.current.onNotification?.(e),
        onResync: () => latest.current.onResync?.(),
      }),
    [subscribe],
  )
}

/** While the live connection is down, lists fall back to refreshing this often. */
export const FALLBACK_REFRESH_MS = 30_000

/**
 * Keeps data fresh: reloads on every tea request event (and after reconnecting), and polls slowly
 * only while the live connection is down.
 */
export function useLiveRefresh(reload: () => void) {
  const status = useRealtimeStatus()
  useRealtimeEvents({ onRequest: reload, onResync: reload })
  const latest = useRef(reload)
  useEffect(() => {
    latest.current = reload
  })
  useEffect(() => {
    if (status === "live") return
    const tick = () => document.visibilityState === "visible" && latest.current()
    const timer = setInterval(tick, FALLBACK_REFRESH_MS)
    return () => clearInterval(timer)
  }, [status])
}

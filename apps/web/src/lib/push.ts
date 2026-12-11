import type { PushConfigDto } from "@spera-tea/shared"
import { api } from "./api"

/**
 * Web Push in the browser: registering the service worker, asking for permission, and telling the API
 * which browser to notify. All of it runs only in the browser.
 */

export type PushSupport =
  /** Everything needed is there. */
  | "supported"
  /** iPhone/iPad Safari tab: push works only after "Add to Home Screen" (iOS 16.4+). */
  | "ios-needs-install"
  /** No service workers / Push API / notifications (old browser, private mode, or not HTTPS). */
  | "unsupported"

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false
  // iPadOS reports itself as a Mac; touch points tell them apart.
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

/** Opened from the home-screen icon rather than a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported"
  const hasApis = window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  if (isIos() && !isStandalone()) return "ios-needs-install"
  return hasApis ? "supported" : "unsupported"
}

/** Registers /sw.js (once per page load) and resolves with the active registration. */
let registering: Promise<ServiceWorkerRegistration> | null = null
export function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  registering ??= navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(() => navigator.serviceWorker.ready)
  return registering
}

/** The VAPID public key is base64url; PushManager wants the raw bytes. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(base64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export const fetchPushConfig = () => api<PushConfigDto>("/notifications/vapid-public-key")

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registerServiceWorker()
  return reg.pushManager.getSubscription()
}

/**
 * Turns notifications on for this browser. Must run from a tap or click: browsers only show the
 * permission prompt for a user gesture. Resolves false when the person declined.
 */
export async function enablePush(publicKey: string): Promise<boolean> {
  const permission = await Notification.requestPermission()
  if (permission !== "granted") return false
  const reg = await registerServiceWorker()
  let sub = await reg.pushManager.getSubscription()
  // A subscription made with different server keys cannot be used: replace it.
  const existingKey = sub?.options.applicationServerKey
  if (sub && existingKey && !sameBytes(new Uint8Array(existingKey), keyBytes(publicKey))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  await api("/notifications/push/subscribe", { method: "POST", body: sub.toJSON() })
  return true
}

/** Turns notifications off for this browser, on the server and in the browser. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  await api("/notifications/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {})
  await sub.unsubscribe()
}

/**
 * Re-sends this browser's subscription so the server has it even after a clean-up (idempotent). Called when
 * the settings card loads.
 */
export async function syncPush(): Promise<boolean> {
  if (Notification.permission !== "granted") return false
  const sub = await currentSubscription()
  if (!sub) return false
  await api("/notifications/push/subscribe", { method: "POST", body: sub.toJSON() })
  return true
}

/**
 * On sign-out: stop this browser receiving the signed-out person's notifications (shared phones). Never
 * blocks sign-out for long.
 */
export async function forgetPushOnSignOut(): Promise<void> {
  if (pushSupport() !== "supported" || !navigator.serviceWorker.controller) return
  await Promise.race([disablePush().catch(() => {}), new Promise((r) => setTimeout(r, 1500))])
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}

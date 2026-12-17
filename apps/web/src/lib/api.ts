import type { ErrorCode } from "@spera-tea/shared"

/** An error returned by the API in the standard `{ error: {...} }` envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "NETWORK_ERROR",
    message: string,
    readonly details: { path: string; message: string }[] = [],
  ) {
    super(message)
    this.name = "ApiError"
  }
}

type Listener = () => void
const unauthenticatedListeners = new Set<Listener>()

/** Lets the auth provider react when any request discovers the session is gone. */
export function onUnauthenticated(listener: Listener): () => void {
  unauthenticatedListeners.add(listener)
  return () => unauthenticatedListeners.delete(listener)
}

/**
 * Same-origin JSON client for `/api/*` (Next.js rewrites it to the API in development; a reverse proxy
 * does the same in production). The session cookie is HttpOnly and sent automatically; the browser adds
 * the Origin header the API requires for state-changing requests.
 */
export async function api<T = unknown>(
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      cache: "no-store",
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.")
  }

  if (res.status === 204) return undefined as T
  const data: unknown = await res.json().catch(() => undefined)
  if (res.ok) return data as T

  const error = (data as { error?: { code?: ErrorCode; message?: string; details?: { path: string; message: string }[] } })?.error
  const apiError = new ApiError(
    res.status,
    error?.code ?? "INTERNAL_ERROR",
    error?.message ?? "Something went wrong. Please try again.",
    error?.details ?? [],
  )
  if (res.status === 401 && !path.startsWith("/auth/login")) unauthenticatedListeners.forEach((l) => l())
  throw apiError
}

/** Converts query parameters to a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    search.set(key, String(value))
  }
  const s = search.toString()
  return s ? `?${s}` : ""
}

/** Uploads a menu picture as the raw request body (the API checks the bytes) and returns its address. */
export async function uploadMenuImage(file: Blob): Promise<string> {
  let res: Response
  try {
    res = await fetch("/api/tea-items/images", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": file.type },
      body: file,
      cache: "no-store",
    })
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.")
  }
  const data: unknown = await res.json().catch(() => undefined)
  if (res.ok) return (data as { imageUrl: string }).imageUrl
  const error = (data as { error?: { code?: ErrorCode; message?: string } })?.error
  if (res.status === 401) unauthenticatedListeners.forEach((l) => l())
  // Details are about the picture, not a form field: shown next to the picture instead.
  throw new ApiError(res.status, error?.code ?? "INTERNAL_ERROR", error?.message ?? "The picture could not be uploaded.")
}

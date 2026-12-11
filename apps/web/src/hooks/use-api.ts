"use client"

import { useCallback, useEffect, useState } from "react"
import { ApiError, api } from "@/lib/api"

interface Result<T> {
  key: string
  data?: T
  error?: ApiError
}

/**
 * Loads `/api{path}` and refetches when `path` changes or `reload()` is called. Pass null to skip.
 * While a refetch is in flight the previous data stays visible (no flicker); `loading` reports it.
 * `refreshMs` refetches periodically while the tab is visible (a stop-gap until real-time updates).
 */
export function useApi<T>(path: string | null, options: { refreshMs?: number } = {}) {
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState<Result<T>>({ key: "" })
  const key = path === null ? "" : `${path}#${version}`

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    api<T>(path, { signal: controller.signal })
      .then((data) => setResult({ key, data }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return
        setResult((prev) => ({
          key,
          data: prev.data,
          error: e instanceof ApiError ? e : new ApiError(0, "INTERNAL_ERROR", "Unexpected error"),
        }))
      })
    return () => controller.abort()
  }, [path, key])

  const reload = useCallback(() => setVersion((v) => v + 1), [])

  const { refreshMs } = options
  useEffect(() => {
    if (path === null || !refreshMs) return
    const tick = () => document.visibilityState === "visible" && reload()
    const timer = setInterval(tick, refreshMs)
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [path, refreshMs, reload])
  const settled = result.key === key
  return {
    data: result.data,
    error: settled ? result.error : undefined,
    loading: path !== null && !settled,
    reload,
  }
}

/** Debounces a fast-changing value (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

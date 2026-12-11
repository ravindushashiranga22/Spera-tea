"use client"

import type { Me, PermissionCode } from "@spera-tea/shared"
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import { ApiError, api, onUnauthenticated } from "@/lib/api"

interface AuthState {
  me: Me | null
  loading: boolean
  refresh: () => Promise<Me | null>
  setMe: (me: Me | null) => void
  logout: () => Promise<void>
  can: (...anyOf: PermissionCode[]) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const data = await api<Me>("/auth/me")
      setMe(data)
      return data
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setMe(null)
        return null
      }
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  // Initial session check. Any failure (401 or unreachable API) leaves the user signed out;
  // the login page then reports a connection problem if there is one.
  useEffect(() => {
    let cancelled = false
    api<Me>("/auth/me")
      .then((data) => !cancelled && setMe(data))
      .catch(() => !cancelled && setMe(null))
      .finally(() => !cancelled && setLoading(false))
    const unsubscribe = onUnauthenticated(() => setMe(null))
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" })
    } finally {
      setMe(null)
    }
  }, [])

  const value = useMemo<AuthState>(
    () => ({
      me,
      loading,
      refresh,
      setMe,
      logout,
      can: (...anyOf) => !!me && anyOf.some((p) => me.permissions.includes(p)),
    }),
    [me, loading, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>")
  return ctx
}

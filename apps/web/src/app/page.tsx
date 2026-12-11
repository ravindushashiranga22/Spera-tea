"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"
import { useAuth } from "@/components/auth/auth-provider"
import { homePath } from "@/lib/navigation"

/** Sends each user to the first area their permissions allow. */
export default function HomeRedirect() {
  const { me, loading } = useAuth()
  const router = useRouter()
  useEffect(() => {
    if (loading) return
    router.replace(me ? homePath(me.permissions) : "/login")
  }, [loading, me, router])
  return null
}

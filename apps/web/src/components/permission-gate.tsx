"use client"

import type { PermissionCode } from "@spera-tea/shared"
import { ShieldX } from "lucide-react"
import { useAuth } from "@/components/auth/auth-provider"
import { EmptyState } from "@/components/states"
import { useT } from "@/i18n/provider"

/** Hides a page from users without any of the listed permissions (UX only; the API enforces access). */
export function PermissionGate({ anyOf, children }: { anyOf: PermissionCode[]; children: React.ReactNode }) {
  const { can } = useAuth()
  const t = useT()
  if (!can(...anyOf)) {
    return <EmptyState icon={ShieldX} title={t.states.noAccess} description={t.states.noAccessText} />
  }
  return <>{children}</>
}

"use client"

import { Badge } from "@/components/ui/badge"
import { useT } from "@/i18n/provider"

export function StatusBadge({ active, activeLabel, inactiveLabel }: { active: boolean; activeLabel?: string; inactiveLabel?: string }) {
  const t = useT()
  return <Badge variant={active ? "secondary" : "outline"}>{active ? (activeLabel ?? t.common.active) : (inactiveLabel ?? t.common.inactive)}</Badge>
}

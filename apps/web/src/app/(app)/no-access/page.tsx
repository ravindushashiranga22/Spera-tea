"use client"

import { ShieldX } from "lucide-react"
import { EmptyState } from "@/components/states"
import { useT } from "@/i18n/provider"

export default function NoAccessPage() {
  const t = useT()
  return <EmptyState icon={ShieldX} title={t.states.noAreasTitle} description={t.states.noAreasText} />
}

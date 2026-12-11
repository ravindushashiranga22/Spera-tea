"use client"

import { Check, Copy } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useT } from "@/i18n/provider"

/** Shows a one-time temporary password. It is never stored in the browser and cannot be shown again. */
export function TempPasswordDialog({
  value,
  onClose,
}: {
  value: { name: string; email: string; password: string } | null
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const t = useT()
  return (
    <Dialog open={!!value} onOpenChange={(open) => !open && (setCopied(false), onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.people.tempTitle(value?.name ?? "")}</DialogTitle>
          <DialogDescription>
            {t.people.tempText(value?.email ?? "")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3">
          <code className="flex-1 font-mono text-base break-all select-all">{value?.password}</code>
          <Button
            variant="outline"
            size="icon"
            aria-label={t.people.copyPassword}
            onClick={async () => {
              if (!value) return
              await navigator.clipboard.writeText(value.password)
              setCopied(true)
            }}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={() => (setCopied(false), onClose())}>{t.people.done}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

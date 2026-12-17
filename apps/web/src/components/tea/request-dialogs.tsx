"use client"

import { LIMITS } from "@spera-tea/shared"
import { Loader2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { TeaRequest } from "@/lib/types"
import { RequestProgress, RequestStatusBadge, SeenReceipt, useStatusLabel } from "./request-status"
import { ScheduleBadge } from "./schedule"
import { useDates } from "@/i18n/format"
import { useI18n, useT } from "@/i18n/provider"


/** Read-only details with the full status history. */
const LATER_STEPS = new Set(["PREPARING", "READY", "DELIVERED"])

export function RequestDetailDialog({
  request,
  onClose,
  showRequester = false,
  asRequester = false,
}: {
  request: TeaRequest | null
  onClose: () => void
  /** The tea shop's view: who ordered it and from which department. */
  showRequester?: boolean
  /** The employee's own order: an accepted order reads "Done". */
  asRequester?: boolean
}) {
  const { t, localized } = useI18n()
  const label = useStatusLabel()
  const time = useDates().dateTime
  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {request && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                {t.tea.requestNo(request.requestNo)} <RequestStatusBadge status={request.status} asRequester={asRequester} />
                <ScheduleBadge request={request} />
              </DialogTitle>
              <DialogDescription>{t.tea.placedAt(time(request.createdAt))}</DialogDescription>
            </DialogHeader>
            {showRequester && (
              <p className="text-sm">
                <span className="font-medium">{request.requester.fullName}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {request.requester.department.name} · {request.requester.employeeId}
                </span>
              </p>
            )}
            <RequestProgress status={request.status} asRequester={asRequester} />
            <SeenReceipt request={request} />
            <ul className="flex flex-col gap-1 text-sm">
              {request.items.map((i) => (
                <li key={i.teaItemId} className="flex justify-between">
                  <span>{localized(i.name, i.nameI18n)}</span>
                  <span className="tabular-nums text-muted-foreground">× {i.quantity}</span>
                </li>
              ))}
            </ul>
            {request.instructions && (
              <p className="rounded-lg bg-muted px-3 py-2 text-sm">
                <span className="font-medium">{t.tea.instructionsLabel}</span>
                {request.instructions}
              </p>
            )}
            {request.reason && (
              <p className="text-sm">
                <span className="font-medium">{request.status === "REJECTED" ? t.tea.reasonFromShop : t.tea.reasonLabel}</span>
                {request.reason}
              </p>
            )}
            <Separator />
            <div>
              <h3 className="mb-2 text-sm font-medium">{t.tea.history}</h3>
              <ol className="flex flex-col gap-2 border-l pl-4">
                {/* Accepted ends an order: later steps of older orders (Preparing, Ready, Delivered) are not shown. */}
                {request.statusHistory.filter((h) => !LATER_STEPS.has(h.to)).map((h, i) => (
                  <li key={i} className="relative text-sm">
                    <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-primary" aria-hidden />
                    <span className="font-medium">{label(h.to)}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {time(h.at)} · {h.from === null ? t.tea.placed : t.tea.by(h.by.fullName)}
                    </span>
                    {h.reason && <span className="block text-muted-foreground">“{h.reason}”</span>}
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Asks for confirmation (and an optional reason) before cancelling. */
export function CancelRequestDialog({
  request,
  onClose,
  onCancelled,
}: {
  request: TeaRequest | null
  onClose: () => void
  onCancelled: (r: TeaRequest) => void
}) {
  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {request && <CancelForm key={request.id} request={request} onClose={onClose} onCancelled={onCancelled} />}
      </DialogContent>
    </Dialog>
  )
}

function CancelForm({ request, onClose, onCancelled }: { request: TeaRequest; onClose: () => void; onCancelled: (r: TeaRequest) => void }) {
  const t = useT()
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      const updated = await api<TeaRequest>(`/tea-requests/${request.id}/cancel`, {
        method: "PATCH",
        body: { reason: reason.trim() || undefined },
      })
      toast.success(t.tea.cancelled(request.requestNo))
      onCancelled(updated)
    } catch (err) {
      handleFormError(err)
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t.tea.cancelTitle(request.requestNo)}</DialogTitle>
        <DialogDescription>{t.tea.cancelText}</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="cancel-reason">{t.tea.reasonOptional}</FieldLabel>
        <Textarea id="cancel-reason" rows={2} maxLength={LIMITS.reasonMax} value={reason} onChange={(e) => setReason(e.target.value)} />
        <FieldDescription>{t.tea.shownToShop}</FieldDescription>
      </Field>
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          {t.tea.keepRequest}
        </Button>
        <Button variant="destructive" onClick={submit} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t.tea.cancelRequest}
        </Button>
      </DialogFooter>
    </>
  )
}

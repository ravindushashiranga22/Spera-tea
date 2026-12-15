"use client"

import { BellRing, Loader2, Send, Share } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/i18n/provider"
import { apiErrorMessage } from "@/i18n/translate"
import { ApiError, api } from "@/lib/api"
import { disablePush, enablePush, fetchPushConfig, pushSupport, syncPush, type PushSupport } from "@/lib/push"

type State =
  | { kind: "loading" }
  /** The server has no VAPID keys: nothing to offer. */
  | { kind: "hidden" }
  | { kind: "unavailable"; support: Exclude<PushSupport, "supported"> }
  | { kind: "ready"; publicKey: string; on: boolean; denied: boolean }

/**
 * "Phone notifications" card: turns Web Push on or off for this browser. The in-app bell, toast and sound
 * keep working either way.
 */
/** `description` replaces the employee wording (the tea shop gets alerts about new requests instead). */
export function PushSettings({ description }: { description?: string } = {}) {
  const t = useT()
  const switchId = useId()
  const [state, setState] = useState<State>({ kind: "loading" })
  const [busy, setBusy] = useState<"toggle" | "test" | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      let next: State
      try {
        const config = await fetchPushConfig()
        const support = pushSupport()
        if (!config.enabled || !config.publicKey) next = { kind: "hidden" }
        else if (support !== "supported") next = { kind: "unavailable", support }
        else {
          const on = await syncPush().catch(() => false)
          next = { kind: "ready", publicKey: config.publicKey, on, denied: Notification.permission === "denied" }
        }
      } catch {
        next = { kind: "hidden" }
      }
      if (!cancelled) setState(next)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (state.kind === "loading" || state.kind === "hidden") return null

  const toggle = async (wantOn: boolean) => {
    if (state.kind !== "ready") return
    setBusy("toggle")
    try {
      if (wantOn) {
        const granted = await enablePush(state.publicKey)
        setState({ ...state, on: granted, denied: !granted && Notification.permission === "denied" })
        if (granted) toast.success(t.push.enabled)
        else toast.error(t.push.denied)
      } else {
        await disablePush()
        setState({ ...state, on: false })
        toast.success(t.push.disabled)
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? apiErrorMessage(t, err) : t.push.failed)
    } finally {
      setBusy(null)
    }
  }

  const sendTest = async () => {
    setBusy("test")
    try {
      await api("/notifications/push/test", { method: "POST" })
      toast.success(t.push.testSent)
    } catch (err) {
      toast.error(apiErrorMessage(t, err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="size-4 shrink-0" aria-hidden />
          {t.push.title}
        </CardTitle>
        <CardDescription>{description ?? t.push.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {state.kind === "unavailable" ? (
          state.support === "ios-needs-install" ? (
            <p role="note" className="flex gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <Share className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{t.push.iosNote}</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t.push.unsupported}</p>
          )
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={switchId} className="text-sm font-medium">
                {state.on ? t.push.on : t.push.enable}
              </label>
              <div className="flex items-center gap-2">
                {busy === "toggle" && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
                <Switch id={switchId} aria-label={t.push.switchLabel} checked={state.on} disabled={busy !== null || (state.denied && !state.on)} onCheckedChange={(v) => void toggle(v)} />
              </div>
            </div>
            {state.denied && !state.on && <p className="text-sm text-destructive">{t.push.denied}</p>}
            {state.on && (
              <Button variant="outline" size="sm" className="self-start" disabled={busy !== null} onClick={() => void sendTest()}>
                {busy === "test" ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
                {t.push.test}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

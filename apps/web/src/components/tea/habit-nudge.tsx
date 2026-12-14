"use client"

import { type HabitNudgeDto, LIMITS, type MyHabitsDto, formatMinuteOfDay } from "@spera-tea/shared"
import { Coffee, Loader2, Minus, Plus, Sparkles } from "lucide-react"
import { useId, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { useI18n } from "@/i18n/provider"
import { apiErrorMessage } from "@/i18n/translate"
import { ApiError, api } from "@/lib/api"
import { useRealtimeEvents } from "@/lib/realtime"
import type { TeaItem, TeaRequest } from "@/lib/types"

/**
 * Today's "your usual drink?" suggestions (docs/habit-nudges.md). Each card starts from the usual order and
 * lets the person change the drink, the number of cups and the note before confirming. Nothing is ordered
 * until they press "Confirm & order"; the server then applies every normal order rule.
 */
export function HabitNudges({ menu, onPlaced }: { menu: TeaItem[] | undefined; onPlaced: (r: TeaRequest) => void }) {
  const nudges = useApi<HabitNudgeDto[]>("/habits/nudges")
  // A new suggestion arrives as a notification; reconnecting may have missed one.
  useRealtimeEvents({
    onNotification: (e) => {
      if (e.notification.type === "HABIT_NUDGE") nudges.reload()
    },
    onResync: nudges.reload,
  })
  if (!menu || !nudges.data || nudges.data.length === 0) return null
  return (
    <>
      {nudges.data.map((n) => (
        <HabitNudgeCard key={n.id} nudge={n} menu={menu} onClosed={nudges.reload} onPlaced={onPlaced} />
      ))}
    </>
  )
}

/** One suggestion. Exported for tests. */
export function HabitNudgeCard({
  nudge,
  menu,
  onClosed,
  onPlaced,
}: {
  nudge: HabitNudgeDto
  menu: TeaItem[]
  onClosed: () => void
  onPlaced: (r: TeaRequest) => void
}) {
  const { t, localized } = useI18n()
  const id = useId()
  const { suggestion } = nudge
  const [itemId, setItemId] = useState(suggestion.teaItemId)
  const [quantity, setQuantity] = useState(suggestion.quantity)
  const [note, setNote] = useState(suggestion.instructions ?? "")
  const [busy, setBusy] = useState<"confirm" | "dismiss" | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const suggestedName = localized(suggestion.name, suggestion.nameI18n)
  const chosen = menu.find((i) => i.id === itemId)
  const chosenName = chosen ? localized(chosen.name, chosen.nameI18n) : suggestedName
  const available = Boolean(chosen?.isAvailable)
  const max = chosen?.maxQuantityPerRequest ?? 1
  const cups = Math.min(quantity, max)

  const fail = (err: unknown) => {
    setProblem(apiErrorMessage(t, err))
    if (err instanceof ApiError && err.code === "NUDGE_CLOSED") onClosed()
  }

  const confirm = async () => {
    setBusy("confirm")
    setProblem(null)
    try {
      const { request } = await api<{ request: TeaRequest }>(`/habits/nudges/${nudge.id}/confirm`, {
        method: "POST",
        body: { items: [{ teaItemId: itemId, quantity: cups }], instructions: note.trim() || undefined },
      })
      toast.success(t.tea.requestSent(request.requestNo))
      onPlaced(request)
      onClosed()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  const dismiss = async () => {
    setBusy("dismiss")
    setProblem(null)
    try {
      await api(`/habits/nudges/${nudge.id}/dismiss`, { method: "POST" })
      toast(t.habits.dismissed)
      onClosed()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card className="border-primary/40" aria-labelledby={`${id}-title`}>
      <CardHeader>
        <CardTitle id={`${id}-title`} className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden />
          {t.habits.cardTitle(suggestedName)}
        </CardTitle>
        <CardDescription>{t.habits.cardText(formatMinuteOfDay(nudge.minuteOfDay), suggestedName)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field>
            <FieldLabel id={`${id}-drink`}>{t.habits.drink}</FieldLabel>
            <Select
              value={itemId}
              onValueChange={(v) => {
                setItemId(v)
                setProblem(null)
              }}
            >
              <SelectTrigger className="w-full" aria-labelledby={`${id}-drink`}>
                <SelectValue placeholder={suggestedName} />
              </SelectTrigger>
              <SelectContent>
                {!chosen && <SelectItem value={suggestion.teaItemId} disabled>{t.habits.outOfStockOption(suggestedName)}</SelectItem>}
                {menu.map((item) => {
                  const name = localized(item.name, item.nameI18n)
                  return (
                    <SelectItem key={item.id} value={item.id} disabled={!item.isAvailable && item.id !== itemId}>
                      {item.isAvailable ? name : t.habits.outOfStockOption(name)}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel id={`${id}-cups`}>{t.habits.cups}</FieldLabel>
            <div className="flex items-center gap-1" role="group" aria-labelledby={`${id}-cups`}>
              <Button type="button" variant="outline" size="icon-sm" aria-label={t.tea.oneLess(chosenName)} disabled={cups <= 1 || busy !== null} onClick={() => setQuantity(Math.max(1, cups - 1))}>
                <Minus />
              </Button>
              <output className="w-6 text-center tabular-nums" aria-live="polite">
                {cups}
              </output>
              <Button type="button" variant="outline" size="icon-sm" aria-label={t.tea.oneMore(chosenName)} disabled={cups >= max || busy !== null} onClick={() => setQuantity(Math.min(max, cups + 1))}>
                <Plus />
              </Button>
            </div>
          </Field>
        </div>
        {!available && (
          <p role="status" className="text-sm text-destructive">
            {t.habits.outOfStock(chosenName)}
          </p>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-note`}>{t.habits.note}</FieldLabel>
          <Textarea id={`${id}-note`} rows={2} maxLength={LIMITS.instructionsMax} placeholder={t.tea.instructionsPlaceholder} value={note} onChange={(e) => setNote(e.target.value)} />
          <FieldDescription>{t.tea.optionalCount(note.length, LIMITS.instructionsMax)}</FieldDescription>
        </Field>
      </CardContent>
      <CardFooter className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={dismiss} disabled={busy !== null}>
          {busy === "dismiss" && <Loader2 className="animate-spin" aria-hidden />}
          {t.habits.notToday}
        </Button>
        <Button onClick={confirm} disabled={busy !== null || !available}>
          {busy === "confirm" ? <Loader2 className="animate-spin" aria-hidden /> : <Coffee aria-hidden />}
          {t.habits.confirm}
        </Button>
      </CardFooter>
      {problem && (
        <p role="alert" className="mx-6 mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}
    </Card>
  )
}

/** "Usual-drink suggestions": the person's own on/off switch, and the routines the app has noticed. */
export function HabitPreferences() {
  const { t, localized } = useI18n()
  const switchId = useId()
  const mine = useApi<MyHabitsDto>("/habits/me")
  const [busy, setBusy] = useState(false)
  if (!mine.data) return null
  const { enabled, officeEnabled, habits } = mine.data

  const toggle = async (on: boolean) => {
    setBusy(true)
    try {
      await api("/habits/preferences", { method: "PUT", body: { enabled: on } })
      toast.success(on ? t.habits.turnedOn : t.habits.turnedOff)
      mine.reload()
    } catch (err) {
      toast.error(apiErrorMessage(t, err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4" aria-hidden />
          {t.habits.prefsTitle}
        </CardTitle>
        <CardDescription>{t.habits.prefsText}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {officeEnabled ? (
          <div className="flex items-center gap-3">
            <Switch id={switchId} checked={enabled} disabled={busy} onCheckedChange={(v) => void toggle(v)} />
            <label htmlFor={switchId} className="text-sm font-medium">
              {t.habits.switchLabel}
            </label>
            <span className="text-sm text-muted-foreground">{enabled ? t.habits.on : t.habits.off}</span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t.habits.officeOff}</p>
        )}
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{t.habits.yourRoutines}</p>
          {habits.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t.habits.noHabits}</p>
          ) : (
            <ul className="list-disc pl-5 text-sm text-muted-foreground">
              {habits.map((h) => (
                <li key={`${h.teaItemId}@${h.minuteOfDay}`}>{t.habits.habitLine(localized(h.name, h.nameI18n), formatMinuteOfDay(h.minuteOfDay), h.pattern === "WEEKDAYS")}</li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

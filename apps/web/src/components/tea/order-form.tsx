"use client"

import { LIMITS, scheduleProblem } from "@spera-tea/shared"
import { Clock, Coffee, Loader2, Minus, Plus, Send, Zap } from "lucide-react"
import Image from "next/image"
import { useState } from "react"
import { toast } from "sonner"
import { EmptyState, ErrorState } from "@/components/states"
import { WhenPicker, officeTimeToday, scheduleProblemText, useOfficeHours } from "@/components/tea/schedule"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, api } from "@/lib/api"
import type { TeaItem, TeaRequest } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useI18n } from "@/i18n/provider"
import { apiErrorMessage } from "@/i18n/translate"

/**
 * The tea menu with quantity steppers. The server re-checks everything (availability, per-item limit,
 * duplicates, open-request limit); the client limits only make the form pleasant to use.
 */
export function OrderForm({
  menu,
  error,
  onRetry,
  onPlaced,
}: {
  menu: TeaItem[] | undefined
  error?: ApiError | undefined
  onRetry: () => void
  onPlaced: (r: TeaRequest) => void
}) {
  const { t, localized } = useI18n()
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [instructions, setInstructions] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // null = as soon as possible; otherwise "HH:MM" today in the office's time zone ("" until chosen).
  const [when, setWhen] = useState<string | null>(null)
  const [checkWhen, setCheckWhen] = useState(false)
  const office = useOfficeHours()

  const chosen = (menu ?? []).filter((i) => i.isAvailable && (quantities[i.id] ?? 0) > 0)
  const totalCups = chosen.reduce((n, i) => n + (quantities[i.id] ?? 0), 0)
  const atItemLimit = chosen.length >= LIMITS.requestItemsMax

  const setQty = (item: TeaItem, q: number) => {
    setProblem(null)
    setQuantities((prev) => ({ ...prev, [item.id]: Math.max(0, Math.min(item.maxQuantityPerRequest, q)) }))
  }

  const scheduledAt = when ? officeTimeToday(when, office, new Date()) : null
  const whenIssue = (): string | null => {
    if (when === null) return null
    if (!scheduledAt) return t.tea.chooseTimeFirst
    const issue = scheduleProblem(scheduledAt, new Date(), office)
    return issue ? scheduleProblemText(t, issue, office) : null
  }
  // An empty time only becomes an error once the person tries to send.
  const whenProblem = when === "" && !checkWhen ? null : whenIssue()

  const submit = async () => {
    if (chosen.length === 0) return
    setCheckWhen(true)
    if (whenIssue()) return
    setBusy(true)
    setProblem(null)
    try {
      const created = await api<TeaRequest>("/tea-requests", {
        method: "POST",
        body: {
          items: chosen.map((i) => ({ teaItemId: i.id, quantity: quantities[i.id] })),
          instructions: instructions.trim() || undefined,
          scheduledFor: scheduledAt ? scheduledAt.toISOString() : undefined,
        },
      })
      toast.success(t.tea.requestSent(created.requestNo))
      setQuantities({})
      setInstructions("")
      setWhen(null)
      setCheckWhen(false)
      onPlaced(created)
    } catch (err) {
      // Business-rule refusals are shown inline next to the button, where the user is looking.
      setProblem(apiErrorMessage(t, err))
      if (err instanceof ApiError && err.code === "ITEM_UNAVAILABLE") onRetry()
    } finally {
      setBusy(false)
    }
  }

  return (
    // overflow-clip (not hidden) keeps the rounded corners and still lets the summary bar stick.
    <Card className="overflow-clip">
      <CardHeader>
        <CardTitle>{t.tea.orderTea}</CardTitle>
        <CardDescription>{t.tea.orderText}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {error ? (
          <ErrorState message={error.message} onRetry={onRetry} />
        ) : !menu ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 2xl:grid-cols-2" aria-busy="true" aria-label={t.tea.loadingMenu}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20" />
            ))}
          </div>
        ) : menu.length === 0 ? (
          <EmptyState icon={Coffee} title={t.tea.menuEmpty} description={t.tea.menuEmptyText} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-1 2xl:grid-cols-2" aria-label={t.tea.teaMenu}>
            {menu.map((item) => {
              const name = localized(item.name, item.nameI18n)
              const description = localized(item.description, item.descriptionI18n)
              const q = quantities[item.id] ?? 0
              const blocked = !item.isAvailable
              return (
                <li
                  key={item.id}
                  className={cn(
                    "flex min-w-0 items-center justify-between gap-3 rounded-xl border p-3 transition-colors dark:border-input dark:bg-secondary",
                    q > 0 && "border-primary bg-primary/5 dark:border-primary dark:bg-primary/15",
                    blocked && "opacity-60",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <MenuImage item={item} />
                    <div className="min-w-0">
                      <p className="font-medium break-words">{name}</p>
                      {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
                      {blocked && (
                        <Badge variant="outline" className="mt-1">
                          {t.tea.unavailable}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {!blocked && (
                    <div className="flex shrink-0 items-center gap-1" role="group" aria-label={t.tea.quantityOf(name)}>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={t.tea.oneLess(name)}
                        disabled={q === 0 || busy}
                        onClick={() => setQty(item, q - 1)}
                      >
                        <Minus />
                      </Button>
                      <output className="w-6 text-center tabular-nums" aria-live="polite">
                        {q}
                      </output>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={t.tea.oneMore(name)}
                        disabled={q >= item.maxQuantityPerRequest || (q === 0 && atItemLimit) || busy}
                        title={q >= item.maxQuantityPerRequest ? t.tea.atMost(item.maxQuantityPerRequest) : undefined}
                        onClick={() => setQty(item, q + 1)}
                      >
                        <Plus />
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <WhenPicker
          value={when}
          onChange={(v) => {
            setProblem(null)
            setWhen(v)
          }}
          problem={whenProblem}
          disabled={busy}
        />
        <Field>
          <FieldLabel htmlFor="instructions">{t.tea.instructions}</FieldLabel>
          <Textarea
            id="instructions"
            rows={2}
            maxLength={LIMITS.instructionsMax}
            placeholder={t.tea.instructionsPlaceholder}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
          <FieldDescription>
            {t.tea.optionalCount(instructions.length, LIMITS.instructionsMax)}
          </FieldDescription>
        </Field>
      </CardContent>
      {/* Once something is chosen the footer becomes a summary bar that stays in view while scrolling the
          menu, so it is always clear what will be ordered and where to send it. */}
      <CardFooter
        className={cn(
          "flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between",
          totalCups > 0 && "sticky bottom-0 z-10 rounded-b-xl border-t border-primary/40 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85",
        )}
      >
        <div className="min-w-0" aria-live="polite">
          {totalCups === 0 ? (
            <p className="text-sm text-muted-foreground">{t.tea.nothingSelected}</p>
          ) : (
            <>
              <p className="text-sm font-medium">{t.tea.cupsSelected(totalCups)}</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label={t.tea.yourOrder}>
                {chosen.map((i) => (
                  <li key={i.id} className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs">
                    {quantities[i.id]} × {localized(i.name, i.nameI18n)}
                  </li>
                ))}
                <li className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
                  {when !== null ? <Clock className="size-3" aria-hidden /> : <Zap className="size-3" aria-hidden />}
                  {when ? t.tea.forTime(when) : when === "" ? t.tea.atTime : t.tea.asap}
                </li>
              </ul>
            </>
          )}
        </div>
        <Button size="lg" className="shrink-0" onClick={submit} disabled={busy || chosen.length === 0}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
          {t.tea.sendRequest}
          {totalCups > 0 && (
            <span className="rounded-full bg-primary-foreground/15 px-1.5 text-xs tabular-nums" aria-hidden>
              {totalCups}
            </span>
          )}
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

/**
 * Site-local images only: built-in ones (/images/menu/x.png) and uploaded ones (/api/menu-images/<id>);
 * other URLs fall back to an icon. Uploads are already small and need the user's session, so they skip
 * Next's image optimiser (which fetches without the session).
 */
export function MenuImage({ item }: { item: Pick<TeaItem, "imageUrl"> }) {
  if (item.imageUrl?.startsWith("/") && !item.imageUrl.startsWith("//")) {
    return (
      <Image
        src={item.imageUrl}
        alt=""
        width={44}
        height={44}
        unoptimized={item.imageUrl.startsWith("/api/")}
        className="size-11 shrink-0 rounded-lg object-cover"
      />
    )
  }
  return (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted" aria-hidden>
      <Coffee className="size-5 text-muted-foreground" />
    </span>
  )
}

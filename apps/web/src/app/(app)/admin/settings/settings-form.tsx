"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { LIMITS, isValidTimeZone } from "@spera-tea/shared"
import { Loader2 } from "lucide-react"
import { useEffect } from "react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { PermissionGate } from "@/components/permission-gate"
import { ErrorState, PageHeader } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { SystemSettings } from "@/lib/settings"
import { useDates } from "@/i18n/format"
import { useT } from "@/i18n/provider"

const CUTOFF_MAX = 200

const hour = (min: number, max: number) =>
  z.number({ error: "Enter a number" }).int("Whole numbers only").min(min, `At least ${min}`).max(max, `At most ${max}`)

const formSchema = z
  .object({
    maxOpenRequestsPerUser: z
      .number({ error: "Enter a number" })
      .int("Whole numbers only")
      .min(1, "At least 1")
      .max(LIMITS.maxOpenRequestsPerUserMax, `At most ${LIMITS.maxOpenRequestsPerUserMax}`),
    notificationSoundDefault: z.boolean(),
    requestCutoffMessage: z.string().trim().max(CUTOFF_MAX),
    habitNudgesEnabled: z.boolean(),
    officeTimeZone: z.string().trim().refine(isValidTimeZone, "badTimeZone"),
    officeWeekdaysOnly: z.boolean(),
    officeStartHour: hour(0, 23),
    officeEndHour: hour(1, 24),
  })
  .refine((v) => v.officeEndHour > v.officeStartHour, { path: ["officeEndHour"], message: "endAfterStart" })
type FormValues = z.infer<typeof formSchema>
const FIELDS = [
  "maxOpenRequestsPerUser",
  "notificationSoundDefault",
  "requestCutoffMessage",
  "habitNudgesEnabled",
  "officeTimeZone",
  "officeWeekdaysOnly",
  "officeStartHour",
  "officeEndHour",
] as const

export function SystemSettingsForm() {
  return (
    <PermissionGate anyOf={["MANAGE_SYSTEM_SETTINGS"]}>
      <SettingsView />
    </PermissionGate>
  )
}

function SettingsView() {
  const t = useT()
  const { dateTime } = useDates()
  const settings = useApi<SystemSettings>("/settings")
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema) })
  const { errors, isSubmitting, isDirty } = form.formState

  useEffect(() => {
    if (!settings.data) return
    form.reset({
      maxOpenRequestsPerUser: settings.data.maxOpenRequestsPerUser,
      notificationSoundDefault: settings.data.notificationSoundDefault,
      requestCutoffMessage: settings.data.requestCutoffMessage ?? "",
      habitNudgesEnabled: settings.data.habitNudgesEnabled,
      officeTimeZone: settings.data.officeTimeZone,
      officeWeekdaysOnly: settings.data.officeWeekdaysOnly,
      officeStartHour: settings.data.officeStartHour,
      officeEndHour: settings.data.officeEndHour,
    })
  }, [settings.data, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api("/settings", { method: "PUT", body: values })
      toast.success(t.settings.saved)
      settings.reload()
    } catch (err) {
      handleFormError(err, form.setError, [...FIELDS])
    }
  })

  return (
    <>
      <PageHeader title={t.settings.title} description={t.settings.text} />
      {settings.error ? (
        <ErrorState message={settings.error.message} onRetry={settings.reload} />
      ) : !settings.data ? (
        <Skeleton className="h-64 w-full max-w-xl" />
      ) : (
        <form onSubmit={onSubmit} noValidate className="flex max-w-xl flex-col gap-6 rounded-xl border p-6">
          <FieldGroup>
            <Field data-invalid={!!errors.maxOpenRequestsPerUser}>
              <FieldLabel htmlFor="max-open">{t.settings.maxOpen}</FieldLabel>
              <Input id="max-open" type="number" min={1} max={LIMITS.maxOpenRequestsPerUserMax} className="w-28" {...form.register("maxOpenRequestsPerUser", { valueAsNumber: true })} />
              <FieldDescription>{t.settings.maxOpenHint}</FieldDescription>
              <FieldError errors={[errors.maxOpenRequestsPerUser]} />
            </Field>
            <Controller
              control={form.control}
              name="notificationSoundDefault"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch id="sound-default" checked={field.value} onCheckedChange={field.onChange} />
                  <div className="flex flex-col gap-1">
                    <FieldLabel htmlFor="sound-default">{t.settings.soundDefault}</FieldLabel>
                    <FieldDescription>{t.settings.soundHint}</FieldDescription>
                  </div>
                </Field>
              )}
            />
            <Field data-invalid={!!errors.requestCutoffMessage}>
              <FieldLabel htmlFor="cutoff">{t.settings.notice}</FieldLabel>
              <Textarea id="cutoff" rows={2} maxLength={CUTOFF_MAX} placeholder={t.settings.noticePlaceholder} {...form.register("requestCutoffMessage")} />
              <FieldDescription>{t.settings.noticeHint}</FieldDescription>
              <FieldError errors={[errors.requestCutoffMessage]} />
            </Field>
          </FieldGroup>
          <FieldGroup>
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-medium">{t.habitSettings.section}</h2>
              <p className="text-sm text-muted-foreground">{t.habitSettings.sectionText}</p>
            </div>
            <Controller
              control={form.control}
              name="habitNudgesEnabled"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch id="habit-enabled" checked={field.value} onCheckedChange={field.onChange} />
                  <div className="flex flex-col gap-1">
                    <FieldLabel htmlFor="habit-enabled">{t.habitSettings.enabled}</FieldLabel>
                    <FieldDescription>{t.habitSettings.enabledHint}</FieldDescription>
                  </div>
                </Field>
              )}
            />
            <Field data-invalid={!!errors.officeTimeZone}>
              <FieldLabel htmlFor="office-tz">{t.habitSettings.timeZone}</FieldLabel>
              <Input id="office-tz" autoComplete="off" spellCheck={false} className="max-w-64" {...form.register("officeTimeZone")} />
              <FieldDescription>{t.habitSettings.timeZoneHint}</FieldDescription>
              <FieldError errors={[errors.officeTimeZone && { message: errors.officeTimeZone.message === "badTimeZone" ? t.habitSettings.badTimeZone : errors.officeTimeZone.message }]} />
            </Field>
            <Controller
              control={form.control}
              name="officeWeekdaysOnly"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch id="office-weekdays" checked={field.value} onCheckedChange={field.onChange} />
                  <div className="flex flex-col gap-1">
                    <FieldLabel htmlFor="office-weekdays">{t.habitSettings.weekdaysOnly}</FieldLabel>
                    <FieldDescription>{t.habitSettings.weekdaysOnlyHint}</FieldDescription>
                  </div>
                </Field>
              )}
            />
            <div className="flex flex-wrap gap-4">
              <Field data-invalid={!!errors.officeStartHour} className="w-auto">
                <FieldLabel htmlFor="office-start">{t.habitSettings.startHour}</FieldLabel>
                <Input id="office-start" type="number" min={0} max={23} className="w-28" {...form.register("officeStartHour", { valueAsNumber: true })} />
                <FieldError errors={[errors.officeStartHour]} />
              </Field>
              <Field data-invalid={!!errors.officeEndHour} className="w-auto">
                <FieldLabel htmlFor="office-end">{t.habitSettings.endHour}</FieldLabel>
                <Input id="office-end" type="number" min={1} max={24} className="w-28" {...form.register("officeEndHour", { valueAsNumber: true })} />
                <FieldError errors={[errors.officeEndHour && { message: errors.officeEndHour.message === "endAfterStart" ? t.habitSettings.endAfterStart : errors.officeEndHour.message }]} />
              </Field>
            </div>
            <FieldDescription>{t.habitSettings.hoursHint}</FieldDescription>
          </FieldGroup>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {settings.data.updatedAt ? t.settings.lastChanged(dateTime(settings.data.updatedAt)) : t.settings.defaults}
            </p>
            <Button type="submit" disabled={isSubmitting || !isDirty}>
              {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
              {t.settings.save}
            </Button>
          </div>
        </form>
      )}
    </>
  )
}

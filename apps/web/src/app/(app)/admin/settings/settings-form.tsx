"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { LIMITS } from "@spera-tea/shared"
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

const formSchema = z.object({
  maxOpenRequestsPerUser: z
    .number({ error: "Enter a number" })
    .int("Whole numbers only")
    .min(1, "At least 1")
    .max(LIMITS.maxOpenRequestsPerUserMax, `At most ${LIMITS.maxOpenRequestsPerUserMax}`),
  notificationSoundDefault: z.boolean(),
  requestCutoffMessage: z.string().trim().max(CUTOFF_MAX),
})
type FormValues = z.infer<typeof formSchema>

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
    })
  }, [settings.data, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api("/settings", { method: "PUT", body: values })
      toast.success(t.settings.saved)
      settings.reload()
    } catch (err) {
      handleFormError(err, form.setError, ["maxOpenRequestsPerUser", "notificationSoundDefault", "requestCutoffMessage"])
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

"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { type ChangePasswordInput, LIMITS, emailNameInPassword, newPasswordSchema } from "@spera-tea/shared"
import { Loader2 } from "lucide-react"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { useAuth } from "@/components/auth/auth-provider"
import { PageHeader } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { PasswordInput } from "@/components/ui/password-input"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import { homePath } from "@/lib/navigation"
import { useT } from "@/i18n/provider"

// Same rules as the API's changePasswordSchema, plus a confirmation field that never leaves the browser.
const formSchema = z
  .object({
    currentPassword: z.string().min(1, "Required"),
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "New password must differ from the current one" })

export default function ChangePasswordPage() {
  const { me, refresh } = useAuth()
  const t = useT()
  const router = useRouter()
  const form = useForm<z.input<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (values) => {
    // Say which word to avoid before sending; the server checks the same rule.
    const name = me ? emailNameInPassword(me.email, values.newPassword) : null
    if (name) {
      form.setError("newPassword", { message: t.auth.hasEmailName(name) }, { shouldFocus: true })
      return
    }
    const body: ChangePasswordInput = { currentPassword: values.currentPassword, newPassword: values.newPassword }
    try {
      await api("/auth/change-password", { method: "POST", body })
      toast.success(t.auth.changed)
      const updated = await refresh()
      router.replace(homePath(updated?.permissions ?? []))
    } catch (err) {
      handleFormError(err, form.setError, ["currentPassword", "newPassword"])
    }
  })

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <PageHeader
        title={t.auth.changeTitle}
        description={me?.mustChangePassword ? t.auth.temporary : undefined}
      />
      <Card>
        <CardContent>
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup>
              <Field data-invalid={!!errors.currentPassword}>
                <FieldLabel htmlFor="currentPassword">{t.auth.currentPassword}</FieldLabel>
                <PasswordInput id="currentPassword" autoComplete="current-password" {...form.register("currentPassword")} />
                <FieldError errors={[errors.currentPassword]} />
              </Field>
              <Field data-invalid={!!errors.newPassword}>
                <FieldLabel htmlFor="newPassword">{t.auth.newPassword}</FieldLabel>
                <PasswordInput id="newPassword" autoComplete="new-password" {...form.register("newPassword")} />
                <FieldDescription>{t.auth.newPasswordHint(LIMITS.passwordMin)}</FieldDescription>
                <FieldError errors={[errors.newPassword]} />
              </Field>
              <Field data-invalid={!!errors.confirmPassword}>
                <FieldLabel htmlFor="confirmPassword">{t.auth.confirmNewPassword}</FieldLabel>
                <PasswordInput id="confirmPassword" autoComplete="new-password" {...form.register("confirmPassword")} />
                <FieldError errors={[errors.confirmPassword]} />
              </Field>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
                {t.auth.changeTitle}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}

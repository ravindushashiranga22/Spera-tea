"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { type RegisterInput, type RegisterResult, type RegistrationOptions, registerSchema } from "@spera-tea/shared"
import { Coffee, Loader2, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useEffect, useState, useSyncExternalStore } from "react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError, api } from "@/lib/api"
import { EmailSuggester } from "@/lib/email-suggestions"
import { LIMITS } from "@spera-tea/shared"
import { SIGNUP_STATUS_KEY, SignupStatus } from "./signup-status"
import { useT } from "@/i18n/provider"
import { apiErrorMessage } from "@/i18n/translate"

const formSchema = registerSchema
  .extend({ confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" })
type FormValues = z.input<typeof formSchema>
const FIELDS = ["fullName", "email", "roleId", "password"] as const
const NAME_DEBOUNCE_MS = 300

export function RegisterForm() {
  const t = useT()
  const [options, setOptions] = useState<RegistrationOptions | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  // The status key from this tab's sign-up: in state right after submitting, and in sessionStorage so a
  // refresh keeps following it (read through useSyncExternalStore: nothing on the server render).
  const [statusKey, setStatusKey] = useState<string | null>(null)
  const savedKey = useSyncExternalStore(
    () => () => {},
    () => sessionStorage.getItem(SIGNUP_STATUS_KEY),
    () => null,
  )
  const [forgotSaved, setForgotSaved] = useState(false)
  const activeKey = statusKey ?? (forgotSaved ? null : savedKey)
  const form = useForm<FormValues, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { fullName: "", email: "", roleId: "", password: "", confirmPassword: "" },
  })

  // Work email suggested from the full name. "auto" stays true until the person types their own address;
  // clearing the field or pressing "Suggest another" hands it back to the suggestions.
  const [suggester] = useState(() => new EmailSuggester())
  const fullName = useWatch({ control: form.control, name: "fullName" })

  const applySuggestion = (email: string) => {
    form.setValue("email", email, { shouldValidate: email !== "", shouldDirty: true })
    if (email === "") form.clearErrors("email")
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      const email = suggester.nameChanged(fullName ?? "")
      if (email !== null) applySuggestion(email)
    }, NAME_DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullName])

  /** Next variation (kamal -> kamal.perera -> kamalp -> kamal42 …), wrapping around. */
  const suggestAnother = () => {
    const email = suggester.next()
    if (email !== null) applySuggestion(email)
  }

  useEffect(() => {
    api<RegistrationOptions>("/auth/register/options")
      .then(setOptions)
      .catch(() => setLoadError(true))
  }, [])

  const onSubmit = form.handleSubmit(async ({ confirmPassword: _confirm, ...values }) => {
    void _confirm
    setFormError(null)
    try {
      const res = await api<RegisterResult>("/auth/register", { method: "POST", body: values satisfies RegisterInput })
      sessionStorage.setItem(SIGNUP_STATUS_KEY, res.statusToken)
      setStatusKey(res.statusToken)
    } catch (err) {
      if (!(err instanceof ApiError)) return setFormError(t.auth.signUpFailed)
      let shown = false
      // Suggested address already taken: move on to the next suggestion and say so; the person submits again.
      if (err.status === 409 && suggester.isAuto) {
        const taken = values.email
        suggestAnother()
        form.setError("email", { message: t.auth.emailTaken(taken) })
        return
      }
      for (const d of err.details) {
        const field = d.path.split(".")[0] as (typeof FIELDS)[number]
        if (FIELDS.includes(field)) {
          form.setError(field, { message: d.message })
          shown = true
        }
      }
      if (!shown) setFormError(apiErrorMessage(t, err))
    }
  })

  const { errors, isSubmitting } = form.formState
  const header = (
    <CardHeader className="items-center text-center">
      <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Coffee className="size-5" aria-hidden />
      </div>
      <CardTitle className="text-xl">{t.auth.createTitle}</CardTitle>
      <CardDescription>{t.auth.createText}</CardDescription>
    </CardHeader>
  )
  const backToSignIn = (
    <CardFooter className="justify-center text-sm text-muted-foreground">
      {t.auth.haveAccount}&nbsp;
      <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
        {t.auth.signIn}
      </Link>
    </CardFooter>
  )

  if (activeKey) {
    return (
      <SignupStatus
        statusKey={activeKey}
        onForget={() => {
          sessionStorage.removeItem(SIGNUP_STATUS_KEY)
          setStatusKey(null)
          setForgotSaved(true)
        }}
      />
    )
  }

  if (loadError || (options && options.roles.length === 0)) {
    return (
      <Card className="w-full max-w-md">
        {header}
        <CardContent>
          <p role="alert" className="text-center text-sm text-muted-foreground">
            {loadError ? t.auth.formLoadFailed : t.auth.signUpClosed}
          </p>
        </CardContent>
        {backToSignIn}
      </Card>
    )
  }

  const text = (name: "fullName", label: string, props: React.ComponentProps<"input"> = {}) => (
    <Field data-invalid={!!errors[name]}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input id={name} aria-invalid={!!errors[name]} {...props} {...form.register(name)} />
      <FieldError errors={[errors[name]]} />
    </Field>
  )
  const choice = (name: "roleId", label: string, placeholder: string, items: { id: string; name: string; description?: string | undefined }[]) => (
    <Field data-invalid={!!errors[name]}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => (
          // Starts empty on purpose: the person must pick a role (no default, no browser autofill).
          <Select value={field.value || undefined} onValueChange={field.onChange} autoComplete="off">
            <SelectTrigger id={name} className="w-full" aria-invalid={!!errors[name]}>
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              {items.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <FieldError errors={errors[name] ? [{ message: errors[name]?.message?.startsWith("Must be") || errors[name]?.message === "Required" ? placeholder : errors[name]?.message }] : []} />
    </Field>
  )

  return (
    <Card className="w-full max-w-md">
      {header}
      <CardContent>
        {!options ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label={t.common.loading}>
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup>
              {text("fullName", t.auth.fullName, { autoComplete: "name", autoFocus: true })}
              <Field data-invalid={!!errors.email}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="email">{t.auth.workEmail}</FieldLabel>
                  <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={suggestAnother} disabled={!fullName?.trim()}>
                    <RefreshCw className="size-3" aria-hidden /> {t.auth.suggestAnother}
                  </Button>
                </div>
                <Input
                  id="email"
                  type="email"
                  autoComplete="off"
                  aria-invalid={!!errors.email}
                  {...form.register("email", {
                    // Typing takes over; an empty field goes back to suggestions.
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                      suggester.emailTyped(e.target.value)
                    },
                  })}
                />
                <FieldDescription>{t.auth.suggestedFromName}</FieldDescription>
                <FieldError errors={[errors.email]} />
              </Field>
              {choice("roleId", t.auth.role, t.auth.chooseRole, options.roles)}
              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="password">{t.auth.password}</FieldLabel>
                <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
                <FieldDescription>{t.auth.passwordHint(LIMITS.passwordMin)}</FieldDescription>
                <FieldError errors={[errors.password]} />
              </Field>
              <Field data-invalid={!!errors.confirmPassword}>
                <FieldLabel htmlFor="confirmPassword">{t.auth.confirmPassword}</FieldLabel>
                <PasswordInput id="confirmPassword" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...form.register("confirmPassword")} />
                <FieldError errors={[errors.confirmPassword]} />
              </Field>
              {formError && (
                <p role="alert" className="text-sm text-destructive">
                  {formError}
                </p>
              )}
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
                {t.auth.createAccount}
              </Button>
            </FieldGroup>
          </form>
        )}
      </CardContent>
      {backToSignIn}
    </Card>
  )
}

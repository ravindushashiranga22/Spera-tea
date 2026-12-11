"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { type LoginInput, type Me, loginSchema } from "@spera-tea/shared"
import { Coffee, Loader2 } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { useAuth } from "@/components/auth/auth-provider"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { ApiError, api } from "@/lib/api"
import { homePath, safeNextPath } from "@/lib/navigation"
import { useT } from "@/i18n/provider"
import { apiErrorMessage } from "@/i18n/translate"

export function LoginForm() {
  const router = useRouter()
  const { me, setMe } = useAuth()
  const t = useT()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<z.input<typeof loginSchema>, unknown, LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  })

  const goHome = (user: Me) => {
    const next = typeof window === "undefined" ? null : safeNextPath(new URLSearchParams(window.location.search).get("next"))
    router.replace(user.mustChangePassword ? "/change-password" : (next ?? homePath(user.permissions)))
  }

  // Already signed in (e.g. opened /login in a new tab).
  useEffect(() => {
    if (me) goHome(me)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me])

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      const user = await api<Me>("/auth/login", { method: "POST", body: values })
      setMe(user)
      goHome(user)
    } catch (err) {
      setFormError(err instanceof ApiError ? apiErrorMessage(t, err) : t.auth.signInFailed)
    }
  })

  const { errors, isSubmitting } = form.formState

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="items-center text-center">
        <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Coffee className="size-5" aria-hidden />
        </div>
        <CardTitle className="text-xl">{t.auth.signInTitle}</CardTitle>
        <CardDescription>{t.auth.signInText}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="email">{t.auth.email}</FieldLabel>
              <Input id="email" type="email" autoComplete="username" autoFocus aria-invalid={!!errors.email} {...form.register("email")} />
              <FieldError errors={[errors.email]} />
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="password">{t.auth.password}</FieldLabel>
              <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register("password")} />
              <FieldError errors={[errors.password]} />
            </Field>
            {formError && (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            )}
            <Button type="submit" disabled={isSubmitting} className="w-full">
              {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
              {t.auth.signIn}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="justify-center text-sm text-muted-foreground">
        {t.auth.newHere}&nbsp;
        <Link href="/register" className="font-medium text-foreground underline underline-offset-4">
          {t.auth.createAnAccount}
        </Link>
      </CardFooter>
    </Card>
  )
}

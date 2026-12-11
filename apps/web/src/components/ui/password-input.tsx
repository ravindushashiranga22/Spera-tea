"use client"

import { Eye, EyeOff } from "lucide-react"
import * as React from "react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useT } from "@/i18n/provider"

/**
 * A password field with a show/hide (eye) button. Drop-in for `<Input type="password">`: every other prop,
 * including the ref from react-hook-form's `register`, goes to the input itself.
 */
function PasswordInput({ className, id, disabled, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  const t = useT()
  const [visible, setVisible] = React.useState(false)
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        disabled={disabled}
        // Never let the browser spell-check or auto-capitalise a revealed password.
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className={cn("pr-9", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={visible ? t.auth.hidePassword : t.auth.showPassword}
        aria-pressed={visible}
        aria-controls={id}
        title={visible ? t.auth.hidePassword : t.auth.showPassword}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
      >
        {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  )
}

export { PasswordInput }

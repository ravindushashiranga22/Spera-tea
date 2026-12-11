import type { FieldValues, Path, UseFormSetError } from "react-hook-form"
import { toast } from "sonner"
import { ApiError } from "@/lib/api"
import { activeDictionary, apiErrorMessage, translateMessage } from "@/i18n/translate"

/** Shows API field errors next to the fields and anything else as a toast, in the current language. */
export function handleFormError<T extends FieldValues>(err: unknown, setError?: UseFormSetError<T>, fields: string[] = []) {
  const t = activeDictionary()
  if (err instanceof ApiError) {
    let shown = false
    if (setError) {
      for (const d of err.details) {
        const field = d.path.split(".")[0]
        if (field && fields.includes(field)) {
          setError(field as Path<T>, { message: translateMessage(t, d.message) })
          shown = true
        }
      }
    }
    if (!shown) toast.error(apiErrorMessage(t, err))
    return
  }
  toast.error(t.common.somethingWrong)
}

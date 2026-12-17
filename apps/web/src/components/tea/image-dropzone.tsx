"use client"

import { LIMITS, MENU_IMAGE_TYPES } from "@spera-tea/shared"
import { ImagePlus, Trash2, Upload } from "lucide-react"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/provider"
import { cn } from "@/lib/utils"

/** Largest side of a stored menu picture; the menu shows them at 44 px, so this is plenty for any screen. */
export const MENU_IMAGE_SIDE = 512
const SOURCE_MB = LIMITS.menuImageSourceBytesMax / 1_000_000

export type PictureChoice = { kind: "keep" } | { kind: "remove" } | { kind: "new"; file: Blob }

/**
 * Shrinks a picture to at most 512 px and re-encodes it (WebP where the browser can, else PNG). Re-encoding
 * also drops anything hidden in the original file, such as the camera's location data.
 */
export async function shrinkPicture(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MENU_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85))
  if (!out) throw new Error("encode failed")
  return out
}

/** Problem with a chosen file before anything is read, or null. */
export function checkPicture(file: { type: string; size: number }, t: ReturnType<typeof useT>): string | null {
  if (!(MENU_IMAGE_TYPES as readonly string[]).includes(file.type)) return t.menu.imageBadType
  if (file.size > LIMITS.menuImageSourceBytesMax) return t.menu.imageTooBig(SOURCE_MB)
  return null
}

/** Drag-and-drop or click-to-choose picture field with a preview, Change and Remove. */
export function ImageDropzone({
  currentUrl,
  value,
  onChange,
  error: outsideError,
  disabled,
}: {
  /** The picture saved on the item now, if any. */
  currentUrl?: string
  value: PictureChoice
  onChange: (choice: PictureChoice) => void
  error?: string
  disabled?: boolean
}) {
  const t = useT()
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const preview = useMemo(() => (value.kind === "new" ? URL.createObjectURL(value.file) : null), [value])
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

  const shown = value.kind === "new" ? preview : value.kind === "keep" ? (currentUrl ?? null) : null

  const pick = async (file: File | undefined) => {
    if (!file) return
    const problem = checkPicture(file, t)
    if (problem) return setError(problem)
    setBusy(true)
    try {
      const small = await shrinkPicture(file)
      if (small.size > LIMITS.menuImageBytesMax) return setError(t.menu.imageTooBig(LIMITS.menuImageBytesMax / 1_000_000))
      setError(null)
      onChange({ kind: "new", file: small })
    } catch {
      setError(t.menu.imageUnreadable)
    } finally {
      setBusy(false)
    }
  }

  const open = () => input.current?.click()
  const shownError = error ?? outsideError

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        id={inputId}
        type="file"
        accept={MENU_IMAGE_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        disabled={disabled}
        data-testid="picture-input"
        onChange={(e) => {
          void pick(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      {shown ? (
        <div className="flex items-center gap-3 rounded-lg border p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview or a signed-in-only picture */}
          <img src={shown} alt={t.menu.imagePreview} className="size-20 shrink-0 rounded-md bg-muted object-cover" />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={open} disabled={disabled || busy}>
              <Upload aria-hidden /> {t.menu.imageChange}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setError(null); onChange({ kind: "remove" }) }} disabled={disabled || busy}>
              <Trash2 aria-hidden /> {t.menu.imageRemove}
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={open}
          disabled={disabled || busy}
          aria-describedby={`${inputId}-hint`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void pick(e.dataTransfer.files?.[0])
          }}
          className={cn(
            "flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-4 text-center text-sm text-muted-foreground transition-colors",
            "hover:border-primary/60 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
            dragging && "border-primary bg-primary/5",
            shownError && "border-destructive",
          )}
        >
          <ImagePlus className={cn("size-6", busy && "animate-pulse")} aria-hidden />
          <span className="font-medium text-foreground">{t.menu.imageDrop}</span>
        </button>
      )}
      <p id={`${inputId}-hint`} className="text-xs text-muted-foreground">{t.menu.imageTypes(SOURCE_MB)}</p>
      {shownError && <p role="alert" className="text-sm text-destructive">{shownError}</p>}
    </div>
  )
}

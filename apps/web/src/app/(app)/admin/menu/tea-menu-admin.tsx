"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { LIMITS } from "@spera-tea/shared"
import { ChevronDown, Coffee, Languages, Loader2, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { ImageDropzone, type PictureChoice } from "@/components/tea/image-dropzone"
import { MenuImage } from "@/components/tea/order-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api, uploadMenuImage } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { TeaItem } from "@/lib/types"
import { useI18n, useT } from "@/i18n/provider"

export function TeaMenuAdmin() {
  return (
    <PermissionGate anyOf={["MANAGE_TEA_MENU"]}>
      <Menu />
    </PermissionGate>
  )
}

function Menu() {
  const { t, localized } = useI18n()
  const list = useApi<TeaItem[]>("/tea-items?includeInactive=true")
  const [editing, setEditing] = useState<TeaItem | "new" | null>(null)

  const toggle = async (item: TeaItem, field: "isActive" | "isAvailable") => {
    try {
      await api(`/tea-items/${item.id}`, { method: "PUT", body: { [field]: !item[field] } })
      const on = !item[field]
      const name = localized(item.name, item.nameI18n)
      toast.success(field === "isActive" ? (on ? t.menu.nowOnMenu(name) : t.menu.nowHidden(name)) : on ? t.menu.nowAvailable(name) : t.menu.nowOutOfStock(name))
      list.reload()
    } catch (err) {
      handleFormError(err)
    }
  }

  return (
    <>
      <PageHeader
        title={t.menu.title}
        description={t.menu.text}
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> {t.menu.newItem}
          </Button>
        }
      />
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <TableSkeleton />
      ) : list.data.length === 0 ? (
        <EmptyState icon={Coffee} title={t.menu.empty} description={t.menu.emptyText} />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table data-stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t.menu.colItem}</TableHead>
                <TableHead>{t.menu.colOnMenu}</TableHead>
                <TableHead>{t.menu.colInStock}</TableHead>
                <TableHead className="text-right">{t.menu.colMax}</TableHead>
                <TableHead className="text-right">{t.menu.colPosition}</TableHead>
                <TableHead className="w-px text-right">
                  <span className="sr-only">{t.common.actions}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((item) => (
                <TableRow key={item.id} className={item.isActive ? undefined : "text-muted-foreground"}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <MenuImage item={item} />
                      <div className="min-w-0">
                        <div className="font-medium">{localized(item.name, item.nameI18n)}</div>
                        {(item.nameI18n?.si || item.nameI18n?.ta) && <div className="text-xs text-muted-foreground">{[item.name, item.nameI18n?.si, item.nameI18n?.ta].filter(Boolean).join(" · ")}</div>}
                        {item.description && <div className="max-w-72 truncate text-xs text-muted-foreground">{localized(item.description, item.descriptionI18n)}</div>}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell data-label={t.menu.colOnMenu}>
                    <div className="flex items-center gap-2">
                      <Switch checked={item.isActive} onCheckedChange={() => toggle(item, "isActive")} aria-label={t.menu.onMenuLabel(item.name)} />
                      {!item.isActive && <Badge variant="outline">{t.menu.hidden}</Badge>}
                    </div>
                  </TableCell>
                  <TableCell data-label={t.menu.colInStock}>
                    <div className="flex items-center gap-2">
                      <Switch checked={item.isAvailable} onCheckedChange={() => toggle(item, "isAvailable")} aria-label={t.menu.inStockLabel(item.name)} />
                      {!item.isAvailable && <Badge variant="outline">{t.menu.outOfStock}</Badge>}
                    </div>
                  </TableCell>
                  <TableCell data-label={t.menu.colMax} className="text-right tabular-nums">{item.maxQuantityPerRequest}</TableCell>
                  <TableCell data-label={t.menu.colPosition} className="text-right tabular-nums">{item.sortOrder}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(item)}>
                      {t.common.edit}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <TeaItemDialog
        value={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          list.reload()
        }}
      />
    </>
  )
}

const formSchema = z.object({
  name: z.string().trim().min(1, "Required").max(LIMITS.teaItemNameMax),
  description: z.string().trim().max(LIMITS.descriptionMax),
  nameSi: z.string().trim().max(LIMITS.teaItemNameMax),
  nameTa: z.string().trim().max(LIMITS.teaItemNameMax),
  descriptionSi: z.string().trim().max(LIMITS.descriptionMax),
  descriptionTa: z.string().trim().max(LIMITS.descriptionMax),
  maxQuantityPerRequest: z.number({ error: "Enter a number" }).int("Whole numbers only").min(1).max(LIMITS.quantityPerItemMax),
  sortOrder: z.number({ error: "Enter a number" }).int("Whole numbers only").min(0).max(10_000),
  isActive: z.boolean(),
  isAvailable: z.boolean(),
})
type FormValues = z.infer<typeof formSchema>

const FIELDS = ["name", "description", "nameSi", "nameTa", "descriptionSi", "descriptionTa", "maxQuantityPerRequest", "sortOrder", "isActive", "isAvailable"]

function TeaItemDialog({ value, onClose, onSaved }: { value: TeaItem | "new" | null; onClose: () => void; onSaved: () => void }) {
  const t = useT()
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema) })
  const { errors, isSubmitting } = form.formState
  const existing = value && value !== "new" ? value : null
  const [picture, setPicture] = useState<PictureChoice>({ kind: "keep" })
  const [pictureError, setPictureError] = useState<string>()
  const [showTranslations, setShowTranslations] = useState(false)
  // Each time the dialog opens for an item, start from its saved picture with translations folded away.
  const [openedFor, setOpenedFor] = useState(value)
  if (openedFor !== value) {
    setOpenedFor(value)
    setPicture({ kind: "keep" })
    setPictureError(undefined)
    setShowTranslations(false)
  }

  useEffect(() => {
    if (!value) return
    form.reset({
      name: existing?.name ?? "",
      description: existing?.description ?? "",
      nameSi: existing?.nameI18n?.si ?? "",
      nameTa: existing?.nameI18n?.ta ?? "",
      descriptionSi: existing?.descriptionI18n?.si ?? "",
      descriptionTa: existing?.descriptionI18n?.ta ?? "",
      maxQuantityPerRequest: existing?.maxQuantityPerRequest ?? 5,
      sortOrder: existing?.sortOrder ?? 0,
      isActive: existing?.isActive ?? true,
      isAvailable: existing?.isAvailable ?? true,
    })
  }, [value, existing, form])

  const onSubmit = form.handleSubmit(async ({ nameSi, nameTa, descriptionSi, descriptionTa, ...rest }) => {
    // Sinhala and Tamil are made by the API from the English. Translations are sent only when someone changed
    // them under "Edit translations"; a cleared one is made again automatically.
    const dirty = form.formState.dirtyFields
    const body: Record<string, unknown> = { ...rest }
    if (dirty.nameSi || dirty.nameTa) body.nameI18n = { si: nameSi, ta: nameTa }
    if (dirty.descriptionSi || dirty.descriptionTa) body.descriptionI18n = { si: descriptionSi, ta: descriptionTa }
    try {
      if (picture.kind === "new") {
        try {
          body.imageUrl = await uploadMenuImage(picture.file)
        } catch (err) {
          setPictureError(err instanceof Error ? err.message : t.menu.imageUnreadable)
          return
        }
      } else if (picture.kind === "remove" && existing?.imageUrl) {
        body.imageUrl = null
      }
      if (existing) await api(`/tea-items/${existing.id}`, { method: "PUT", body })
      else await api("/tea-items", { method: "POST", body })
      toast.success(existing ? t.menu.saved(rest.name) : t.menu.added(rest.name))
      onSaved()
    } catch (err) {
      handleFormError(err, form.setError, FIELDS)
    }
  })

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{existing ? t.menu.editItem(existing.name) : t.menu.newMenuItem}</DialogTitle>
          <DialogDescription>{t.menu.dialogText}</DialogDescription>
        </DialogHeader>
        <form id="tea-item-form" onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="item-name">{t.menu.nameEn}</FieldLabel>
              <Input id="item-name" maxLength={LIMITS.teaItemNameMax} {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={!!errors.description}>
              <FieldLabel htmlFor="item-description">{t.menu.descriptionEn}</FieldLabel>
              <Textarea id="item-description" rows={2} maxLength={LIMITS.descriptionMax} {...form.register("description")} />
              <FieldError errors={[errors.description]} />
            </Field>
            <p className="-mt-2 flex items-start gap-2 text-xs text-muted-foreground">
              <Languages className="mt-px size-3.5 shrink-0" aria-hidden />
              <span>
                {t.menu.autoTranslated}{" "}
                {existing && (
                  <button
                    type="button"
                    className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline"
                    aria-expanded={showTranslations}
                    aria-controls="item-translations"
                    onClick={() => setShowTranslations((v) => !v)}
                  >
                    {showTranslations ? t.menu.hideTranslations : t.menu.editTranslations}
                    <ChevronDown className={showTranslations ? "size-3 rotate-180" : "size-3"} aria-hidden />
                  </button>
                )}
              </span>
            </p>
            {existing && showTranslations && (
              <fieldset id="item-translations" className="flex flex-col gap-3 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">{t.common.translations}</legend>
                <p className="-mt-1 text-xs text-muted-foreground">{t.menu.translationsEditHint}</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="item-name-si">{t.menu.nameSi}</FieldLabel>
                    <Input id="item-name-si" lang="si" maxLength={LIMITS.teaItemNameMax} {...form.register("nameSi")} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="item-name-ta">{t.menu.nameTa}</FieldLabel>
                    <Input id="item-name-ta" lang="ta" maxLength={LIMITS.teaItemNameMax} {...form.register("nameTa")} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="item-desc-si">{t.menu.descriptionSi}</FieldLabel>
                    <Textarea id="item-desc-si" lang="si" rows={2} maxLength={LIMITS.descriptionMax} {...form.register("descriptionSi")} />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="item-desc-ta">{t.menu.descriptionTa}</FieldLabel>
                    <Textarea id="item-desc-ta" lang="ta" rows={2} maxLength={LIMITS.descriptionMax} {...form.register("descriptionTa")} />
                  </Field>
                </div>
              </fieldset>
            )}
            <Field data-invalid={!!pictureError}>
              <FieldLabel>{t.menu.image}</FieldLabel>
              <ImageDropzone
                currentUrl={existing?.imageUrl}
                value={picture}
                onChange={(choice) => {
                  setPictureError(undefined)
                  setPicture(choice)
                }}
                error={pictureError}
                disabled={isSubmitting}
              />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field data-invalid={!!errors.maxQuantityPerRequest}>
                <FieldLabel htmlFor="item-max">{t.menu.colMax}</FieldLabel>
                <Input id="item-max" type="number" min={1} max={LIMITS.quantityPerItemMax} {...form.register("maxQuantityPerRequest", { valueAsNumber: true })} />
                <FieldError errors={[errors.maxQuantityPerRequest]} />
              </Field>
              <Field data-invalid={!!errors.sortOrder}>
                <FieldLabel htmlFor="item-order">{t.menu.colPosition}</FieldLabel>
                <Input id="item-order" type="number" min={0} {...form.register("sortOrder", { valueAsNumber: true })} />
                <FieldDescription>{t.menu.lowerFirst}</FieldDescription>
                <FieldError errors={[errors.sortOrder]} />
              </Field>
            </div>
            <Controller
              control={form.control}
              name="isActive"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch id="item-active" checked={field.value} onCheckedChange={field.onChange} />
                  <FieldLabel htmlFor="item-active">{t.menu.colOnMenu}</FieldLabel>
                </Field>
              )}
            />
            <Controller
              control={form.control}
              name="isAvailable"
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Switch id="item-available" checked={field.value} onCheckedChange={field.onChange} />
                  <FieldLabel htmlFor="item-available">{t.menu.colInStock}</FieldLabel>
                </Field>
              )}
            />
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="tea-item-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
            {t.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

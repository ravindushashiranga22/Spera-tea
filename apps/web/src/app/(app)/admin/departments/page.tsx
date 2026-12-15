"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { createDepartmentSchema } from "@spera-tea/shared"
import { Building2, Loader2, Plus } from "lucide-react"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { StatusBadge } from "@/components/admin/status-badge"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Department } from "@/lib/types"
import { useI18n, useT } from "@/i18n/provider"

export default function DepartmentsPage() {
  return (
    <PermissionGate anyOf={["MANAGE_DEPARTMENTS"]}>
      <Departments />
    </PermissionGate>
  )
}

function Departments() {
  const { t, localized } = useI18n()
  const list = useApi<Department[]>("/departments?includeInactive=true")
  const [editing, setEditing] = useState<Department | "new" | null>(null)

  const toggle = async (d: Department) => {
    try {
      await api(`/departments/${d.id}/status`, { method: "PATCH", body: { isActive: !d.isActive } })
      toast.success(d.isActive ? t.departments.deactivated : t.departments.activated)
      list.reload()
    } catch (err) {
      handleFormError(err)
    }
  }

  return (
    <>
      <PageHeader
        title={t.departments.title}
        description={t.departments.text}
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> {t.departments.newDepartment}
          </Button>
        }
      />
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <TableSkeleton />
      ) : list.data.length === 0 ? (
        <EmptyState icon={Building2} title={t.departments.none} />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table data-stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t.departments.colDepartment}</TableHead>
                <TableHead>{t.departments.colActive}</TableHead>
                <TableHead className="w-px text-right">
                  <span className="sr-only">{t.common.actions}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <div className="font-medium">{localized(d.name, d.nameI18n)}</div>
                    {(d.nameI18n?.si || d.nameI18n?.ta) && <div className="text-xs text-muted-foreground">{[d.name, d.nameI18n?.si, d.nameI18n?.ta].filter(Boolean).join(" · ")}</div>}
                    {d.description && <div className="text-xs text-muted-foreground">{d.description}</div>}
                  </TableCell>
                  <TableCell data-label={t.departments.colActive}>
                    <div className="flex items-center gap-2">
                      <Switch checked={d.isActive} onCheckedChange={() => toggle(d)} aria-label={t.departments.activeLabel(d.name)} />
                      <StatusBadge active={d.isActive} activeLabel={t.common.active} inactiveLabel={t.common.inactive} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(d)}>
                      {t.common.edit}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <DepartmentDialog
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

function DepartmentDialog({ value, onClose, onSaved }: { value: Department | "new" | null; onClose: () => void; onSaved: () => void }) {
  const form = useForm<z.input<typeof createDepartmentSchema>, unknown, z.output<typeof createDepartmentSchema>>({
    resolver: zodResolver(createDepartmentSchema),
  })
  const t = useT()
  const { errors, isSubmitting } = form.formState
  const existing = value && value !== "new" ? value : null

  useEffect(() => {
    if (value) form.reset({ name: existing?.name ?? "", nameI18n: { si: existing?.nameI18n?.si ?? "", ta: existing?.nameI18n?.ta ?? "" }, description: existing?.description ?? "" })
  }, [value, existing, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (existing) await api(`/departments/${existing.id}`, { method: "PUT", body: values })
      else await api("/departments", { method: "POST", body: values })
      toast.success(existing ? t.departments.saved : t.departments.created)
      onSaved()
    } catch (err) {
      handleFormError(err, form.setError, ["name", "description"])
    }
  })

  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existing ? t.departments.editDepartment : t.departments.newDepartment}</DialogTitle>
        </DialogHeader>
        <form id="dept-form" onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="dept-name">{t.common.name}</FieldLabel>
              <Input id="dept-name" {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dept-name-si">{t.departments.nameSi}</FieldLabel>
                <Input id="dept-name-si" lang="si" {...form.register("nameI18n.si")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="dept-name-ta">{t.departments.nameTa}</FieldLabel>
                <Input id="dept-name-ta" lang="ta" {...form.register("nameI18n.ta")} />
              </Field>
            </div>
            <p className="-mt-3 text-xs text-muted-foreground">{t.common.translationsHint}</p>
            <Field data-invalid={!!errors.description}>
              <FieldLabel htmlFor="dept-description">{t.common.description}</FieldLabel>
              <Textarea id="dept-description" rows={2} {...form.register("description")} />
              <FieldError errors={[errors.description]} />
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="dept-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
            {t.common.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

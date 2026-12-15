"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { createEmployeeSchema } from "@spera-tea/shared"
import { Loader2 } from "lucide-react"
import { useEffect, useState } from "react"
import { Controller, useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Department, Employee, Role } from "@/lib/types"
import { useI18n, useT } from "@/i18n/provider"

const FIELDS = ["employeeId", "fullName", "email", "departmentId", "phone", "jobTitle", "roleIds"]
type FormInput = z.input<typeof createEmployeeSchema>
type FormOutput = z.output<typeof createEmployeeSchema>

export function EmployeeFormDialog({
  open,
  employee,
  departments,
  roles,
  canAssignRoles,
  onClose,
  onSaved,
}: {
  open: boolean
  /** Edit when set, create otherwise. */
  employee: Employee | null
  departments: Department[]
  roles: Role[]
  canAssignRoles: boolean
  onClose: () => void
  onSaved: (result: { employee: Employee; temporaryPassword?: string }) => void
}) {
  const { t, localized } = useI18n()
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(createEmployeeSchema) })
  const { errors, isSubmitting } = form.formState

  useEffect(() => {
    if (!open) return
    form.reset({
      // New employees get an ID from the server; only editing shows (and can change) it.
      employeeId: employee?.employeeId,
      fullName: employee?.fullName ?? "",
      email: employee?.email ?? "",
      departmentId: employee?.department?.id ?? "",
      phone: employee?.phone ?? "",
      jobTitle: employee?.jobTitle ?? "",
      roleIds: [],
    })
  }, [open, employee, form])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (employee) {
        const { roleIds: _ignored, ...profile } = values
        void _ignored
        const updated = await api<Employee>(`/employees/${employee.id}`, { method: "PUT", body: profile })
        toast.success(t.people.updated)
        onSaved({ employee: updated })
      } else {
        const created = await api<{ employee: Employee; temporaryPassword: string }>("/employees", { method: "POST", body: values })
        onSaved(created)
      }
    } catch (err) {
      handleFormError(err, form.setError, FIELDS)
    }
  })

  const text = (name: "employeeId" | "fullName" | "email" | "phone" | "jobTitle", label: string, type = "text") => (
    <Field data-invalid={!!errors[name]}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input id={name} type={type} aria-invalid={!!errors[name]} {...form.register(name)} />
      <FieldError errors={[errors[name]]} />
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{employee ? t.people.editEmployee : t.people.addEmployee}</DialogTitle>
          <DialogDescription>
            {employee ? t.people.updateText : t.people.createText}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate id="employee-form">
          <FieldGroup>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {text("fullName", t.people.fullName)}
              {employee ? text("employeeId", t.people.colEmployeeId) : text("email", t.people.email, "email")}
            </div>
            {employee && text("email", t.people.email, "email")}
            <Field data-invalid={!!errors.departmentId}>
              <FieldLabel htmlFor="departmentId">{t.people.department}</FieldLabel>
              <Controller
                control={form.control}
                name="departmentId"
                render={({ field }) => (
                  <Select value={field.value || undefined} onValueChange={field.onChange}>
                    <SelectTrigger id="departmentId" className="w-full" aria-invalid={!!errors.departmentId}>
                      <SelectValue placeholder={t.people.chooseDepartment} />
                    </SelectTrigger>
                    <SelectContent>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {localized(d.name, d.nameI18n)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError errors={errors.departmentId ? [{ message: t.people.chooseDepartment }] : []} />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {text("jobTitle", t.people.jobTitle)}
              {text("phone", t.people.phone, "tel")}
            </div>
            {!employee && canAssignRoles && (
              <Controller
                control={form.control}
                name="roleIds"
                render={({ field }) => (
                  <RoleChecklist roles={roles} value={field.value ?? []} onChange={field.onChange} />
                )}
              />
            )}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="employee-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
            {employee ? t.common.save : t.people.createEmployee}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RoleChecklist({ roles, value, onChange }: { roles: Role[]; value: string[]; onChange: (v: string[]) => void }) {
  const t = useT()
  return (
    <FieldSet>
      <FieldLegend variant="label">{t.people.roles}</FieldLegend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {roles.map((r) => {
          const id = `role-${r.id}`
          return (
            <label key={r.id} htmlFor={id} className="flex items-center gap-2 text-sm">
              <Checkbox
                id={id}
                checked={value.includes(r.id)}
                onCheckedChange={(checked) => onChange(checked ? [...value, r.id] : value.filter((v) => v !== r.id))}
              />
              {r.name}
              {!r.isActive && <span className="text-xs text-muted-foreground">{t.people.inactiveTag}</span>}
            </label>
          )
        })}
      </div>
    </FieldSet>
  )
}

export function EmployeeRolesDialog({
  employee,
  roles,
  onClose,
  onSaved,
}: {
  employee: Employee | null
  roles: Role[]
  onClose: () => void
  onSaved: (e: Employee) => void
}) {
  return (
    <Dialog open={!!employee} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {employee && <RolesEditor key={employee.id} employee={employee} roles={roles} onClose={onClose} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

/** Keyed by employee so its selection always starts from that employee's current roles. */
function RolesEditor({
  employee,
  roles,
  onClose,
  onSaved,
}: {
  employee: Employee
  roles: Role[]
  onClose: () => void
  onSaved: (e: Employee) => void
}) {
  const t = useT()
  const [value, setValue] = useState<string[]>(() => employee.roles.map((r) => r.id))
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    try {
      const updated = await api<Employee>(`/employees/${employee.id}/roles`, { method: "PUT", body: { roleIds: value } })
      toast.success(t.people.rolesUpdated)
      onSaved(updated)
    } catch (err) {
      handleFormError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t.people.rolesFor(employee.fullName)}</DialogTitle>
        <DialogDescription>{t.people.rolesText}</DialogDescription>
      </DialogHeader>
      <RoleChecklist roles={roles} value={value} onChange={setValue} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          {t.common.cancel}
        </Button>
        <Button onClick={save} disabled={busy}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t.people.saveRoles}
        </Button>
      </DialogFooter>
    </>
  )
}

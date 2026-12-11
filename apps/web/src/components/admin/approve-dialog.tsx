"use client"

import { Loader2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Department, Employee } from "@/lib/types"
import { useI18n } from "@/i18n/provider"

/**
 * Approves a self-registered account. People don't choose a department when they sign up, so the
 * administrator sets it here (the server refuses to activate an account without one).
 */
export function ApproveDialog({
  employee,
  departments,
  onClose,
  onApproved,
}: {
  employee: Employee | null
  departments: Department[]
  onClose: () => void
  onApproved: () => void
}) {
  // Mounted with key={employee.id}, so this starts from each person's current department.
  const [departmentId, setDepartmentId] = useState(employee?.department?.id ?? "")
  const [saving, setSaving] = useState(false)
  const { t, localized } = useI18n()

  const approve = async () => {
    if (!employee || !departmentId) return
    setSaving(true)
    try {
      if (departmentId !== employee.department?.id) {
        await api(`/employees/${employee.id}`, { method: "PUT", body: { departmentId } })
      }
      await api(`/employees/${employee.id}/status`, { method: "PATCH", body: { status: "ACTIVE" } })
      toast.success(t.people.approved(employee.fullName))
      onApproved()
    } catch (err) {
      handleFormError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={employee !== null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.people.approveTitle(employee?.fullName ?? "")}</DialogTitle>
          <DialogDescription>
            {t.people.approveText(employee?.email ?? "")}
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel>{t.people.roleRequested}</FieldLabel>
            <div className="flex flex-wrap gap-1">
              {employee?.roles.length ? employee.roles.map((r) => <Badge key={r.id} variant="secondary">{r.name}</Badge>) : <span className="text-sm text-muted-foreground">{t.people.noRole}</span>}
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="approve-department">{t.people.department}</FieldLabel>
            <Select value={departmentId || undefined} onValueChange={setDepartmentId}>
              <SelectTrigger id="approve-department" className="w-full">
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
            <FieldDescription>{t.people.departmentNeeded}</FieldDescription>
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t.common.cancel}
          </Button>
          <Button onClick={approve} disabled={saving || !departmentId}>
            {saving && <Loader2 className="animate-spin" aria-hidden />}
            {t.people.approve}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

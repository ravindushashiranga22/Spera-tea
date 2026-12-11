"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { createRoleSchema } from "@spera-tea/shared"
import { Loader2, Plus, ShieldCheck } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"
import { StatusBadge } from "@/components/admin/status-badge"
import { useAuth } from "@/components/auth/auth-provider"
import { PermissionGate } from "@/components/permission-gate"
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from "@/components/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useApi } from "@/hooks/use-api"
import { api } from "@/lib/api"
import { handleFormError } from "@/lib/form-errors"
import type { Paginated, Role } from "@/lib/types"
import { useT } from "@/i18n/provider"

export default function RolesPage() {
  return (
    <PermissionGate anyOf={["MANAGE_ROLES"]}>
      <Roles />
    </PermissionGate>
  )
}

function Roles() {
  const t = useT()
  const list = useApi<Paginated<Role>>("/roles?pageSize=100")
  const [open, setOpen] = useState(false)
  return (
    <>
      <PageHeader
        title={t.roles.title}
        description={t.roles.text}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus /> {t.roles.newRole}
          </Button>
        }
      />
      {list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data ? (
        <TableSkeleton />
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={ShieldCheck} title={t.roles.none} />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table data-stack>
            <TableHeader>
              <TableRow>
                <TableHead>{t.roles.colRole}</TableHead>
                <TableHead className="text-right">{t.roles.colPrivileges}</TableHead>
                <TableHead className="text-right">{t.roles.colEmployees}</TableHead>
                <TableHead>{t.common.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/admin/roles/${r.id}`} className="inline-flex min-h-11 min-w-11 items-center font-medium underline-offset-4 hover:underline sm:min-h-0">
                      {r.name}
                    </Link>
                    {r.description && <div className="text-xs text-muted-foreground">{r.description}</div>}
                  </TableCell>
                  <TableCell data-label={t.roles.colPrivileges} className="text-right tabular-nums">{r.permissionCodes.length}</TableCell>
                  <TableCell data-label={t.roles.colEmployees} className="text-right tabular-nums">{r.userCount ?? 0}</TableCell>
                  <TableCell data-label={t.common.status}>
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge active={r.isActive} />
                      {r.selfRegistration && <Badge variant="outline">{t.roles.signUp}</Badge>}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <CreateRoleDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}

const nameSchema = createRoleSchema.pick({ name: true, description: true })

function CreateRoleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter()
  const { can } = useAuth()
  const t = useT()
  const form = useForm<z.input<typeof nameSchema>, unknown, z.output<typeof nameSchema>>({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: "", description: "" },
  })
  const { errors, isSubmitting } = form.formState
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const role = await api<Role>("/roles", { method: "POST", body: values })
      toast.success(t.roles.created(role.name))
      form.reset()
      onClose()
      router.push(`/admin/roles/${role.id}`)
    } catch (err) {
      handleFormError(err, form.setError, ["name", "description"])
    }
  })
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.roles.newRole}</DialogTitle>
          <DialogDescription>
            {can("MANAGE_PERMISSIONS")
              ? t.roles.nextScreen
              : t.roles.someoneElse}
          </DialogDescription>
        </DialogHeader>
        <form id="role-form" onSubmit={onSubmit} noValidate>
          <FieldGroup>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="role-name">{t.common.name}</FieldLabel>
              <Input id="role-name" placeholder={t.roles.namePlaceholder} {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={!!errors.description}>
              <FieldLabel htmlFor="role-description">{t.common.description}</FieldLabel>
              <Textarea id="role-description" rows={2} {...form.register("description")} />
              <FieldDescription>{t.roles.descriptionHint}</FieldDescription>
              <FieldError errors={[errors.description]} />
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="role-form" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" aria-hidden />}
            {t.roles.createRole}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

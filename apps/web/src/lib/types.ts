import type { PermissionCode } from "@spera-tea/shared"
import type { LocalizedExtras } from "@spera-tea/shared"

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface Employee {
  id: string
  employeeId: string
  fullName: string
  email: string
  /** PENDING: signed themselves up and waiting for approval. */
  status: "ACTIVE" | "INACTIVE" | "PENDING"
  department: { id: string; name: string; nameI18n?: LocalizedExtras } | null
  roles: { id: string; name: string; isActive: boolean }[]
  phone?: string
  jobTitle?: string
  mustChangePassword: boolean
  lastLoginAt?: string
  createdAt: string
}

export interface Role {
  id: string
  name: string
  description?: string
  permissionCodes: PermissionCode[]
  isActive: boolean
  isSystem: boolean
  /** Offered on the public sign-up form. */
  selfRegistration: boolean
  userCount?: number
  updatedAt: string
}

export interface Department {
  id: string
  name: string
  nameI18n?: LocalizedExtras
  description?: string
  isActive: boolean
}

export interface PermissionInfo {
  /** Internal identifier: used in API calls only, never displayed. */
  code: PermissionCode
  /** Plain-English name shown to people. */
  title: string
  group: "TEA_REQUESTS" | "TEA_QUEUE" | "ADMINISTRATION"
  description: string
}

export interface TeaItem {
  id: string
  name: string
  nameI18n?: LocalizedExtras
  description?: string
  descriptionI18n?: LocalizedExtras
  imageUrl?: string
  isActive: boolean
  isAvailable: boolean
  maxQuantityPerRequest: number
  sortOrder: number
}

export type RequestStatus = "PENDING" | "ACCEPTED" | "PREPARING" | "READY" | "DELIVERED" | "REJECTED" | "CANCELLED"

export interface TeaRequest {
  id: string
  requestNo: number
  status: RequestStatus
  items: { teaItemId: string; name: string; nameI18n?: LocalizedExtras; quantity: number }[]
  instructions?: string
  requester: { id: string; fullName: string; employeeId: string; department: { id: string; name: string } }
  assignedTo?: { id: string; fullName: string }
  reason?: string
  statusHistory: { from: RequestStatus | null; to: RequestStatus; at: string; by: { id: string; fullName: string }; reason?: string }[]
  canCancel: boolean
  completedAt?: string
  /** Preferred delivery time (ISO); null = as soon as possible. */
  scheduledFor: string | null
  /** When a tea maker first saw the order (ISO); null while unseen (docs/order-seen.md). */
  seenAt: string | null
  seenBy?: { id: string; fullName: string }
  createdAt: string
  updatedAt: string
}

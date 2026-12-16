import type { PermissionCode } from "@spera-tea/shared"
import type { TeaItem, TeaRequest } from "@/lib/types"

export const id = (n: number) => n.toString(16).padStart(24, "0")

export function teaRequest(overrides: Partial<TeaRequest> = {}): TeaRequest {
  const now = new Date().toISOString()
  return {
    id: id(1),
    requestNo: 1001,
    status: "PENDING",
    items: [{ teaItemId: id(10), name: "Milk Tea", quantity: 2 }],
    instructions: "Less sugar, room 4",
    requester: { id: id(2), fullName: "Nimal Perera", employeeId: "SE-101", department: { id: id(3), name: "Engineering" } },
    statusHistory: [{ from: null, to: "PENDING", at: now, by: { id: id(2), fullName: "Nimal Perera" } }],
    canCancel: false,
    scheduledFor: null,
    seenAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

export function teaItem(overrides: Partial<TeaItem> = {}): TeaItem {
  return {
    id: id(10),
    name: "Milk Tea",
    description: "Tea with milk.",
    isActive: true,
    isAvailable: true,
    maxQuantityPerRequest: 3,
    sortOrder: 0,
    ...overrides,
  }
}

/** A `can()` that answers from a fixed permission list. */
export const canFrom = (held: PermissionCode[]) => (...anyOf: PermissionCode[]) => anyOf.some((p) => held.includes(p))

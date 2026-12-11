import type { Metadata } from "next"
import { EmployeeDashboard } from "./employee-dashboard"

export const metadata: Metadata = { title: "My tea" }

export default function DashboardPage() {
  return <EmployeeDashboard />
}

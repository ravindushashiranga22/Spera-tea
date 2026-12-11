import type { Metadata } from "next"
import { AllRequests } from "../../tea-shop/history/tea-shop-history"

export const metadata: Metadata = { title: "All requests" }

export default function AllRequestsPage() {
  return <AllRequests />
}

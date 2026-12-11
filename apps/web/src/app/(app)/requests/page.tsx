import type { Metadata } from "next"
import { RequestHistory } from "./request-history"

export const metadata: Metadata = { title: "My requests" }

export default function RequestsPage() {
  return <RequestHistory />
}

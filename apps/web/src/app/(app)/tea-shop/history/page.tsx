import type { Metadata } from "next"
import { TeaShopHistory } from "./tea-shop-history"

export const metadata: Metadata = { title: "Request history" }

export default function TeaShopHistoryPage() {
  return <TeaShopHistory />
}

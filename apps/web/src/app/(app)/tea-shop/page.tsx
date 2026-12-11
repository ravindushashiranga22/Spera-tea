import type { Metadata } from "next"
import { TeaShopBoard } from "./tea-shop-board"

export const metadata: Metadata = { title: "Tea shop" }

export default function TeaShopPage() {
  return <TeaShopBoard />
}

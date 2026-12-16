import type { Metadata } from "next"
import { Suspense } from "react"
import { TeaShopBoard } from "./tea-shop-board"

export const metadata: Metadata = { title: "Tea shop" }

export default function TeaShopPage() {
  // The board reads ?order= (a tapped notification), which needs a Suspense boundary.
  return (
    <Suspense>
      <TeaShopBoard />
    </Suspense>
  )
}

import type { Metadata } from "next"
import { TeaMenuAdmin } from "./tea-menu-admin"

export const metadata: Metadata = { title: "Tea menu" }

export default function TeaMenuPage() {
  return <TeaMenuAdmin />
}

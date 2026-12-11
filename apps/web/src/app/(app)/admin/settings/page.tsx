import type { Metadata } from "next"
import { SystemSettingsForm } from "./settings-form"

export const metadata: Metadata = { title: "Settings" }

export default function SettingsPage() {
  return <SystemSettingsForm />
}

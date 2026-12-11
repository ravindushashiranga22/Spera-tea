import { Suspense } from "react"
import { AppShell } from "@/components/app-shell"
import { RequireAuth } from "@/components/auth/require-auth"
import { Skeleton } from "@/components/ui/skeleton"
import { RealtimeProvider } from "@/lib/realtime"

function ShellFallback() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-32 w-full" />
    </div>
  )
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // The shell reads the current URL (active link, redirects); with Cache Components that must sit
  // inside Suspense so the static shell can prerender the fallback.
  return (
    <Suspense fallback={<ShellFallback />}>
      <RequireAuth>
        <RealtimeProvider>
          <AppShell>{children}</AppShell>
        </RealtimeProvider>
      </RequireAuth>
    </Suspense>
  )
}

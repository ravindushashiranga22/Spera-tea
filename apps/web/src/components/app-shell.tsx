"use client"

import { Coffee, KeyRound, LogOut, Menu } from "lucide-react"
import Link from "next/link"
import { useTheme } from "next-themes"
import { usePathname, useRouter } from "next/navigation"
import { useAuth } from "@/components/auth/auth-provider"
import { usePendingSignups } from "@/components/admin/pending-signups"
import { ConnectionStatus, NotificationBell } from "@/components/notifications/notification-bell"
import { THEME_OPTIONS, ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { activeHref, visibleNav } from "@/lib/navigation"
import { forgetPushOnSignOut } from "@/lib/push"
import { useT } from "@/i18n/provider"
import { LanguageSwitcher } from "@/components/language-switcher"

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, logout } = useAuth()
  const t = useT()
  const { theme, setTheme } = useTheme()
  const themeLabels = { light: t.nav.themeLight, dark: t.nav.themeDark, system: t.nav.themeSystem }
  const pathname = usePathname()
  const router = useRouter()
  const items = visibleNav(me?.permissions ?? [])
  const main = items.filter((i) => i.section === "main")
  const admin = items.filter((i) => i.section === "admin")
  const current = activeHref(pathname, items)
  const pendingSignups = usePendingSignups()
  const badge = (href: string) =>
    href === "/admin/employees" && pendingSignups.count > 0 ? (
      <span className="ml-auto rounded-full bg-amber-500 px-1.5 text-xs font-medium text-white tabular-nums" aria-label={t.nav.waitingForApproval(pendingSignups.count)}>
        {pendingSignups.count}
      </span>
    ) : null

  const signOut = async () => {
    // This browser should not keep getting the signed-out person's tea updates (shared phones).
    await forgetPushOnSignOut()
    await logout()
    router.replace("/login")
  }

  const link = (href: string, label: string) => {
    const active = href === current
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center rounded-md px-3 py-2 text-sm transition-colors hover:bg-muted",
          active ? "bg-muted font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
        {badge(href)}
      </Link>
    )
  }

  const initials = (me?.fullName ?? "?")
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  return (
    <div className="flex min-h-svh w-full">
      <aside className="hidden w-60 shrink-0 flex-col gap-6 border-r bg-muted/30 p-4 md:flex">
        <Link href="/" className="flex items-center gap-2 px-3 font-semibold">
          <Coffee className="size-5" aria-hidden /> Spera Tea
        </Link>
        <nav aria-label={t.nav.main} className="flex flex-col gap-1">
          {main.map((i) => link(i.href, t.nav.items[i.href] ?? i.label))}
        </nav>
        {admin.length > 0 && (
          <nav aria-label={t.nav.administration} className="flex flex-col gap-1">
            <p className="px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">{t.nav.administration}</p>
            {admin.map((i) => link(i.href, t.nav.items[i.href] ?? i.label))}
          </nav>
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-1 border-b px-2 sm:gap-2 sm:px-4">
          <div className="flex min-w-0 items-center gap-1 md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={t.nav.openNavigation}>
                  <Menu />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                {items.map((i) => (
                  <DropdownMenuItem key={i.href} onSelect={() => router.push(i.href)}>
                    {t.nav.items[i.href] ?? i.label}
                    {badge(i.href)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="truncate font-semibold">Spera Tea</span>
          </div>
          <div className="ml-auto flex shrink-0 items-center sm:gap-1">
            <ConnectionStatus />
            <LanguageSwitcher />
            {/* On phones the theme choice lives in the account menu, so the header stays uncrowded. */}
            <div className="hidden sm:block">
              <ThemeToggle />
            </div>
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2 px-2" aria-label={t.nav.accountMenu}>
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
                    {initials}
                  </span>
                  <span className="hidden text-sm sm:inline">{me?.fullName}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-1rem)]">
                <DropdownMenuLabel className="flex flex-col">
                  <span>{me?.fullName}</span>
                  <span className="text-xs font-normal break-all text-muted-foreground">{me?.email}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {[me?.department ? me.department.name : undefined, ...(me?.roles.map((r) => r.name) ?? [])].filter(Boolean).join(" · ")}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="sm:hidden">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t.nav.theme}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                    {THEME_OPTIONS.map(({ value, icon: Icon }) => (
                      <DropdownMenuRadioItem key={value} value={value}>
                        <Icon className="size-4" aria-hidden />
                        {themeLabels[value]}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                </div>
                <DropdownMenuItem onSelect={() => router.push("/change-password")}>
                  <KeyRound /> {t.nav.changePassword}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={signOut}>
                  <LogOut /> {t.nav.signOut}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  )
}

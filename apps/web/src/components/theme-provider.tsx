"use client"

import { ThemeProvider as NextThemesProvider } from "next-themes"

/**
 * Light, dark or "system" (follows the operating system). The choice is kept per browser in localStorage;
 * a tiny inline script applies it before the first paint, so pages never flash the wrong colours.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  )
}

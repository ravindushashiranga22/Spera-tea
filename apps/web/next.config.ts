import path from "node:path"
import type { NextConfig } from "next"

/** Where the API listens. Browsers only ever talk to this app's origin; `/api/*` is proxied. */
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000"

/** Optional: the API's public address when the live connection goes there directly (see lib/realtime.tsx). */
const REALTIME_ORIGIN = process.env.NEXT_PUBLIC_REALTIME_ORIGIN ? new URL(process.env.NEXT_PUBLIC_REALTIME_ORIGIN).origin : null

/**
 * Content Security Policy. Next.js inlines small bootstrap scripts, so script-src needs 'unsafe-inline'
 * (a nonce would force every page to render dynamically); everything else is limited to this origin.
 * The dev server additionally needs eval for fast refresh.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Same-origin API and Socket.IO (ws/wss to this host), plus the API's own address for a direct live connection.
  `connect-src 'self'${REALTIME_ORIGIN ? ` ${REALTIME_ORIGIN} ${REALTIME_ORIGIN.replace(/^http/, "ws")}` : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ")

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
]

const nextConfig: NextConfig = {
  // The container image (apps/web/Dockerfile) builds a self-contained server; `next start` is used otherwise.
  ...(process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone" as const, outputFileTracingRoot: path.join(import.meta.dirname, "../..") }
    : {}),
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${API_ORIGIN}/api/:path*` },
      // Socket.IO (long-polling and WebSocket upgrade). The client omits the trailing slash so Next's
      // trailing-slash redirect never applies; the API expects it, so it is added here.
      { source: "/socket.io", destination: `${API_ORIGIN}/socket.io/` },
    ]
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker must never be served from a cache, or fixes to it would not reach phones.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ]
  },
}

export default nextConfig

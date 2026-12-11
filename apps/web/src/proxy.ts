import { SESSION_COOKIE } from "@spera-tea/shared"
import { type NextRequest, NextResponse } from "next/server"

/**
 * Fast redirect to /login when there is no session cookie at all. It does not validate the session:
 * the API does that on every request, and the client shell redirects if /api/auth/me returns 401.
 */
export function proxy(request: NextRequest) {
  const hasCookie = request.cookies.has(SESSION_COOKIE.secure) || request.cookies.has(SESSION_COOKIE.insecure)
  if (!hasCookie) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  // Everything except the sign-in and sign-up pages, the API and its Socket.IO endpoint, Next.js internals and static files.
  matcher: ["/((?!login|register|api|socket\\.io|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
}

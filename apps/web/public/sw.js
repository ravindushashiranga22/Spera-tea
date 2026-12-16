/*
 * Spera Tea service worker. It only handles push messages and taps on notifications; it caches nothing
 * and does not touch page requests, so the app always loads fresh from the server.
 */

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

/** Accept only paths on this site as the page to open. */
function safePath(url) {
  try {
    const u = new URL(url, self.location.origin)
    return u.origin === self.location.origin ? u.pathname + u.search : "/dashboard"
  } catch {
    return "/dashboard"
  }
}

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: event.data ? event.data.text() : "" }
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Spera Tea"
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      // A newer update for the same order replaces the old one, and still buzzes.
      renotify: typeof data.tag === "string",
      vibrate: [200, 100, 200],
      // The order it is about (if any): the url already opens it, e.g. /tea-shop?order=<id>.
      data: {
        url: safePath(data.url || "/dashboard"),
        requestId: typeof data.requestId === "string" && /^[a-f0-9]{24}$/i.test(data.requestId) ? data.requestId : undefined,
      },
    }),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const path = (event.notification.data && event.notification.data.url) || "/dashboard"
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      // Reuse an open tab or the installed app if there is one.
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "focus" in client) {
          await client.focus()
          if ("navigate" in client) await client.navigate(path).catch(() => {})
          return
        }
      }
      await self.clients.openWindow(path)
    })(),
  )
})

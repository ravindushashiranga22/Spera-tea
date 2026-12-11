import type { MetadataRoute } from "next"

/**
 * Web app manifest (served at /manifest.webmanifest). It lets people install the app with "Add to Home
 * Screen"; on iPhone that is required before the app may show push notifications.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Spera Tea",
    short_name: "Spera Tea",
    description: "Order office tea and get told when it is ready.",
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#171717",
    theme_color: "#171717",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}

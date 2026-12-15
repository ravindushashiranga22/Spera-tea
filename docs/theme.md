# Colour theme

Light mode uses a coffee theme taken from the Spera Tea brand palette; dark mode is a true-black, neutral charcoal theme with a tea-amber accent. All colours live as CSS variables in `apps/web/src/app/globals.css` (`:root` for light, `.dark` for dark). Components use the tokens (`bg-primary`, `text-muted-foreground`, …), never raw hex values.

## Palette

| Role | Token | Light (coffee) | Dark (true black) |
|---|---|---|---|
| Page background | `background` | `#FBF5EC` cream | `#09090B` |
| Cards, sidebar, menus | `card`, `sidebar`, `popover` | `#FFFCF7` / `#F6EADB` | `#111113` |
| Raised items, inputs | `secondary`, `muted` | `#F3E4CF` / `#F3E8DA` | `#18181B` |
| Borders / input borders | `border`, `input` | `#E6D3BC` / `#CDB291` | `#232327` / `#2E2E34` |
| Hover surface | `accent` | `#FBD9C2` citrus | `#232327` |
| Primary (buttons, active nav, progress) | `primary` | `#743D1E` chocolate | `#D97706` tea amber |
| Primary hover | `primary-hover` | `#5E3118` | `#B45309` |
| Text on primary | `primary-foreground` | `#FFF8EF` | `#09090B` (white on amber fails contrast) |
| Active nav item | `sidebar-accent` | `#FBD9C2` | amber tint `rgba(217,119,6,0.14)` with `#F59E0B` text |
| Text | `foreground` | `#2B1A10` | `#F4F4F5` |
| Secondary text | `muted-foreground` | `#76563F` | `#A1A1AA` |
| Placeholders | `placeholder` | `#76563F` | `#71717A` |
| Focus ring | `ring` | `#96712A` ferment | `#D97706` |
| Destructive | `destructive` | `#B83A22` | `#EF4444` |

The three dark surface steps (canvas `#09090B`, cards `#111113`, raised `#18181B`) give the hierarchy; keep new
components on those steps rather than adding new greys. The browser bar colour (`layout.tsx`) and the installed-app
splash colour (`manifest.ts`) follow the page background.

## Buttons

Every button uses the one primary (chocolate) style: the tea-shop steps (Accept, Start preparing, Mark ready, Mark delivered), page links such as Request history and Detailed reports, and dialog buttons such as Keep request and Cancel. The `outline` button variant is deliberately the same chocolate fill as `default` (`components/ui/button.tsx`). Do not give individual actions their own colours. Only Reject, Cancel request and similar actions that undo or refuse something use the red `destructive` style.

## Toast messages

Pop-up messages (`components/ui/sonner.tsx`) take their colours from the theme, not sonner's stock green and pink. Success messages are vanilla with chocolate text, errors a light brick tint with red text, warnings citrus peach, and plain notifications use the card colour. The View button on a notification is chocolate like every other button.

## Status badges

Order statuses keep their own hues so they stay easy to tell apart at a glance: Waiting is amber, Accepted sky, Preparing orange, Ready green, Rejected red, and Delivered and Cancelled a plain grey-brown (`components/tea/request-status.tsx`). In dark mode they are outlined tints: in progress (Waiting, Preparing) amber `#F59E0B`, Accepted sky, Ready emerald `#10B981`, Rejected and Cancelled red. Each badge always shows its label too, so colour is never the only signal.

## Contrast rule

Every text and background pair must meet WCAG AA, 4.5:1 (3:1 for large text). The focus ring must reach 3:1 against the page. The theme was checked in light and dark mode on the tea shop, dashboard, my requests, and the admin overview, employees, tea menu, reports and audit pages; no text failed. The true-black dark mode was re-checked on the dashboard, tea shop, my requests, employees, settings and reports (no failures). Placeholders (`#71717A`) are hint text and sit below 4.5:1 on purpose; never use the `placeholder` colour for real labels. Re-check contrast whenever you change a value here.

## Dashboard layout notes

- **Order summary bar**: once a drink is chosen, the order card's footer lists the drinks (`2 × Milk Tea`) and the
  cup count on the Send button, and sticks to the bottom of the screen while scrolling the menu. The card uses
  `overflow-clip` rather than `overflow-hidden`, because `hidden` stops a child from sticking.
- **Count badges**: "In progress" shows how many requests are open, "Recently finished" how many orders placed
  today (from midnight on the device) have finished.
- **Sidebar**: stays in place and scrolls on its own, so long admin menus are never cut off on short screens. The
  header stays at the top while the page scrolls.

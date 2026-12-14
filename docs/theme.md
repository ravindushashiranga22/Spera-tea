# Colour theme

The web app uses a coffee theme taken from the Spera Tea brand palette. All colours live as CSS variables in `apps/web/src/app/globals.css` (`:root` for light, `.dark` for dark). Components use the tokens (`bg-primary`, `text-muted-foreground`, …), never raw hex values.

## Palette

| Role | Brand colour | Light | Dark |
|---|---|---|---|
| Page background | Vanilla cream / espresso | `#FBF5EC` | `#1B120C` |
| Text | Dark roast | `#2B1A10` | `#F7EBDC` |
| Cards | Cream | `#FFFCF7` | `#251810` |
| Primary (buttons, links, active nav) | Chocolate | `#743D1E` | `#F4A77C` |
| Secondary / muted surfaces | Vanilla | `#F3E4CF` / `#F3E8DA` | `#3A271A` / `#33221A` |
| Accent (hover, highlights) | Citrus peach | `#FBD9C2` | `#4A2E1C` |
| Focus ring | Ferment gold | `#96712A` | `#D3AD5F` |
| Destructive | Brick red | `#B83A22` | `#F07B61` |

The browser bar colour (`layout.tsx`) and the installed-app colours (`manifest.ts`) use the same values.

## Buttons

Every button uses the one primary (chocolate) style: the tea-shop steps (Accept, Start preparing, Mark ready, Mark delivered), page links such as Request history and Detailed reports, and dialog buttons such as Keep request and Cancel. The `outline` button variant is deliberately the same chocolate fill as `default` (`components/ui/button.tsx`). Do not give individual actions their own colours. Only Reject, Cancel request and similar actions that undo or refuse something use the red `destructive` style.

## Toast messages

Pop-up messages (`components/ui/sonner.tsx`) take their colours from the theme, not sonner's stock green and pink. Success messages are vanilla with chocolate text, errors a light brick tint with red text, warnings citrus peach, and plain notifications use the card colour. The View button on a notification is chocolate like every other button.

## Status badges

Order statuses keep their own hues so they stay easy to tell apart at a glance: Waiting is amber, Accepted sky, Preparing orange, Ready green, Rejected red, and Delivered and Cancelled a plain grey-brown (`components/tea/request-status.tsx`). Each badge always shows its label too, so colour is never the only signal.

## Contrast rule

Every text and background pair must meet WCAG AA, 4.5:1 (3:1 for large text). The focus ring must reach 3:1 against the page. The theme was checked in light and dark mode on the tea shop, dashboard, my requests, and the admin overview, employees, tea menu, reports and audit pages; no text failed. Re-check contrast whenever you change a value here.

# Mobile audit (December 2026)

How every screen behaves on phones (360–430 px), tablets (768 px) and desktop, what was wrong, what was
changed, and how it was checked. Desktop sizes and layouts are unchanged: every mobile rule applies below
the `sm` breakpoint (640 px) or on touch screens only.

## How it was measured

Each screen was opened in the browser pane with the viewport emulated at 360×740, 375×812, 390×844,
430×932, 768×1024 and 1280×800, in English, Sinhala and Tamil. A script ran on each page and reported:

- **page width**: `document.documentElement.scrollWidth` against `clientWidth` (any difference means the
  page scrolls sideways);
- **small targets**: visible buttons, links, tabs, switches and selects under 44×44 px;
- **clipped text**: elements whose text is wider or taller than their box;
- **input font size**: inputs, selects and text areas under 16 px (iOS zooms in on those);
- **scroll areas**: elements that scroll sideways on purpose.

## Issues found, by screen

| Screen / component | Issue (before) | Fix |
|---|---|---|
| Overview (`/admin`) | Page 819 px wide on a 360 px phone: the screen-reader copy of each chart's data was a `<table>` with `sr-only`, and tables ignore the 1 px width. | The hidden table sits inside an `sr-only` `<div>`. Stat tiles show two per row on phones. |
| Reports (`/admin/reports`) | Page 1091 px wide (same hidden table). Filters were fixed widths (160–192 px) and wrapped unevenly. Report tables needed sideways scrolling. | Same table fix. Filters in a two-column grid on phones (department full width). Report tables become cards. Tile labels wrap. |
| Header (all signed-in screens) | Icon buttons 32 px, language button 50×28. Brand, language, theme, bell and account crowded together. The account menu could be wider than the screen, and a long email pushed it wider. | All header buttons 44 px. The theme switch moves into the account menu on phones. The brand name truncates. The account menu is at most screen width − 1 rem, and the email breaks anywhere. |
| Language pills (sign-in, sign-up, settings) | 28 px tall. | 44×44 px minimum on phones. |
| Buttons, selects, inputs (all screens) | 28–32 px tall. | 44 px on phones (`h-11 sm:h-8` etc. in `components/ui`). Icon buttons 44×44. |
| Switches (menu, privileges) | 32×18 px target. | Visual size unchanged. The invisible tap area grows to 44 px tall on phones. |
| Dropdown and select items | 24–28 px rows. | 44 px rows on phones. |
| Badges | Fixed `h-5` clipped Sinhala and Tamil (taller glyphs, line-height 1.5). | `min-h-5`, so the badge grows with the text. |
| Dialogs and alert dialogs | Long forms (menu item with translations, employee form) ran off the bottom of short phones, so the footer was unreachable. | At most screen height − 2 rem, scrolling inside the dialog, with no scroll bleed into the page. Checked on 360×640: the menu dialog scrolls and Save/Cancel are reachable at 44 px. |
| Order form (`/dashboard`) | Item cards 17 px wider than their column, so their right edge was cut off: a truncated description gave each grid item a large minimum width. Quantity ± buttons 28 px. Two columns at 768 px squeezed names to one letter per line. | Cards can shrink (`min-w-0`, `grid-cols-1`). ± buttons 44 px. One column from `md` up to `2xl`. |
| Dashboard recent requests | Rows 39 px tall. | 44 px. |
| Tea shop queue cards (`/tea-shop`) | Reject and the main action sat side by side at 28 px. Sinhala and Tamil labels did not wrap. | On phones both buttons are full width, the main action (Accept / Start preparing / Mark ready / Mark delivered) twice as wide, with a 12 px gap from Reject. Labels wrap to a second line instead of overflowing. Request title is a 44 px target. |
| Tea shop "finished today" rows | 37 px tall. | 44 px. |
| Request history, All requests, My requests | Tables 820–849 px wide in a sideways scroller. Request numbers were 21 px tall links. | On phones each row becomes a card: the request number is the title and the other columns are label/value lines. Links are 44×44 px. |
| Employees | Table 878 px wide. ⋯ row action 28 px. Approve and Reject crowded together. | Card per employee (name and email as the title). The actions row wraps with an 8 px gap. ⋯ is 44 px. |
| Roles, role detail | Table 550 px wide. Role name links 18 px tall. | Cards. Role links are 44 px targets. |
| Privileges, role privilege editor | Table 725 px wide. Area tabs 1014 px in an unmarked scroller, and at 768 px the tab bar pushed the page to 869 px. The save bar was always pinned and covered the list. | Cards (status and access switch as lines). Tabs 44 px tall on phones, with the bar capped at its column width. The save bar is pinned only when there are unsaved changes, with full-width buttons on phones. |
| Departments, Tea menu (admin) | Tables 463 / 697 px wide. | Cards. |
| Audit log | Table 677 px wide. Filters at fixed widths. | Cards (time as the title, changes wrap). Filters in a two-column grid. |
| Pagination | 28 px arrows. | 44 px. |
| 404 page | "Go home" link 20 px tall. | 44 px. |
| Sign-in / sign-up | The language and theme controls in the corner could overlap the card on short phones. | Extra top padding on phones. |
| Tablets (touch, 640 px and wider) | The `sm:` steps shrink controls to mouse sizes, and inputs drop to 14 px from `md` (iPad zooms in). Sidebar links 36 px. | A `pointer: coarse` rule restores the 44 px minimum for buttons, selects, inputs, tabs and sidebar links, and 16 px input text. |

Also checked with no change needed:

- inputs on phones were already 16 px (`text-base md:text-sm`);
- no text was clipped inside buttons or badges in any language;
- no animations were added (only existing transitions and the loading spinner).

## How the table cards work

A table marked `<Table data-stack>` becomes one card per row below 640 px (CSS in `app/globals.css`):

- the header row is hidden;
- the first cell is the card's title;
- every other cell is a line with its column name taken from `data-label`;
- cells with no `data-label` (row actions) are right-aligned;
- cells hidden on small screens (`hidden md:table-cell`) stay hidden.

To make a new table stack, add `data-stack` to the `<Table>` and `data-label={…}` (the translated column
name) to each cell after the first.

## Verification checklist

Results from 11 December 2026 (local dev servers, in-memory database).

| Check | 360 | 375 | 390 | 430 | 768 | 1280 |
|---|---|---|---|---|---|---|
| No sideways page scroll on any signed-in screen (14 routes) | ✅ | ✅ | ✅ (all 14, Sinhala) | ✅ (dashboard) | ✅ (after the tab-bar fix) | ✅ |
| Tap targets ≥ 44 px (script found none smaller) | ✅ | ✅ | ✅ | ✅ | ⚠️ see note 1 | n/a (mouse sizes kept) |
| Inputs ≥ 16 px | ✅ | ✅ | ✅ | ✅ | ⚠️ see note 1 | n/a |
| No clipped text in buttons and badges (Sinhala, Tamil) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Wide tables shown as cards | ✅ | ✅ | ✅ | ✅ | tables with scroll | tables |

Flows checked by hand:

- [x] Order tea at 375 px (Sinhala): add an item, send.
- [x] Tea shop at 375 px (Sinhala): the new order card shows Reject (wrapping onto two lines) beside a wider
      Accept. Accept → Start preparing → Mark ready → Mark delivered, each a single full-width 44 px button.
- [x] Menu item dialog at 360×640 (Tamil): scrolls inside, Save/Cancel reachable.
- [x] Employees, Privileges, Menu, Reports, Audit at 360 px (Tamil) and 390 px (Sinhala): cards, no overflow.
- [x] Account menu at 360 px: fits, email wraps, theme choice inside it.
- [x] Desktop at 1280 px: tables keep their headers; buttons and inputs still 32 px.

Not verified:

1. **Touch tablets.** The browser pane cannot emulate a touch screen at 768 px, so the `pointer: coarse`
   rule (44 px targets and 16 px inputs on tablets) was not seen working. Check it on a real iPad or Android
   tablet.
2. **Sign-in and sign-up pages.** They redirect when signed in, so they were not re-audited after the change.
   Check them signed out at 360 px.
3. **On-screen keyboard.** Emulation has no software keyboard. Check on a real phone that the order form's
   instructions box and the dialog fields stay visible when the keyboard is open.
4. **Real devices in general.** All measurements come from viewport emulation in one Chromium browser, not
   Safari on iOS.

## Table and button alignment sweep (15 December 2026)

Every signed-in page was checked at 375, 1280 and 1600 px wide, in English, Sinhala and Tamil, with a script that flags
button groups that wrap onto two lines, button labels that overflow, and tables wider than their box.

- **Employees**: the actions column was fixed at 48 px, so Approve, Reject and ⋯ stacked unevenly. The column now sizes to
  its buttons, which stay on one line; between phone width and 1536 px Approve and Reject are icon buttons (✓ ✕, with a
  tooltip and a full screen-reader name). Status and last-sign-in cells and multi-word headings may wrap, so the long
  Sinhala and Tamil labels don't push the buttons out of view.
- **Departments, Tea menu, My requests**: the actions column is right-aligned and sized to its button.
- **Reports**: two tables per row only from 1536 px; the seven-column employee table always takes a full row (last on
  wide screens). Headings and the name column may wrap.
- **All requests / Request history**: placed and finished times may wrap onto two lines when space is short.
- **Audit log (phone)**: long record ids break instead of widening the card.
- Known and accepted: in Tamil at 1280 px the Reports employee table is 14 px wider than its card and scrolls inside it,
  because two headings ("நிராகரிக்கப்பட்டவை", "ரத்துசெய்யப்பட்டவை") are single words that cannot wrap.

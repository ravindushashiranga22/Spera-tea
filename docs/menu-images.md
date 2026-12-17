# Menu pictures and automatic translation

The Add/Edit menu item dialog (`/admin/menu`, `MANAGE_TEA_MENU`) has a picture drop area instead of an
image path field. Sinhala and Tamil are no longer typed in: they are made from the English when the item is
saved.

## Pictures

**In the browser** (`apps/web/src/components/tea/image-dropzone.tsx`)
- Drag a picture onto the area, or click it to choose one. Accepted: PNG, JPEG, WebP, up to 5 MB.
  Other types and larger files are refused at once, with a message under the area.
- The picture is shrunk to at most 512 px and re-encoded (WebP, or PNG where the browser cannot make WebP).
  Re-encoding also drops hidden data such as a phone's location. A typical picture ends up at 10–100 KB.
- A preview shows with **Change** and **Remove**. Nothing is uploaded until **Save**.

**On the server**
- `POST /api/tea-items/images` (`MANAGE_TEA_MENU`). The body is the raw file, with Content-Type
  `image/png`, `image/jpeg` or `image/webp`; only this route reads a binary body, up to 1 MB (413 above).
- The type is read from the file's first bytes, never from the file name or the type the browser
  claims. Anything that is not a real PNG, JPEG or WebP is refused (400), so an SVG or HTML file cannot
  get in. The file name is never stored.
- Pictures are stored in MongoDB (`menuImages` collection), because the API's host (Render, free plan)
  has no lasting disk. The answer is `{ imageUrl: "/api/menu-images/<id>" }`, saved on the item.
- `GET /api/menu-images/:id` serves a picture to any signed-in user, with its checked type,
  `X-Content-Type-Options: nosniff` and a long private cache (a picture never changes under its id).
- Saving an item with an `/api/menu-images/` address that does not exist is refused (400).
- When a picture is replaced or removed (`imageUrl: null`), the old upload is deleted once no item uses it.

**Existing pictures** under `/images/menu/…` (the four built-in drinks) keep working, and are never deleted.

## Automatic translation

`apps/api/src/services/translate.ts`, used on `POST /tea-items` and `PUT /tea-items/:id`:

1. **Built-in dictionary**: the seeded drinks (names and descriptions with their reviewed translations)
   plus a few common words such as tea, coffee and milk. No outside call.
2. **MyMemory** (free, no key, about 5,000 characters a day): only the English menu name or description is
   sent, never anything about people. Text over 500 bytes, quota notices and untranslated echoes are ignored.
3. If both fail, the translation stays empty and the app shows the English. Saving never fails because of
   translation.

`TRANSLATION_SERVICE=off` keeps step 1 only. Tests never call the outside service.

**When translations are made**
- A new item: from its English name and description.
- An edit: only when the English name or description changes. Other edits (stock, position, picture)
  keep the existing translations.

**Correcting a wrong translation.** In the Edit dialog, the small **Edit translations** link opens the
Sinhala and Tamil fields. A translation changed there is kept as typed; one cleared there is made again
automatically. Translations are sent only when one of these fields was changed.

## Manual check

1. As an admin, open Tea menu → New item. There is no image path and no Sinhala/Tamil box.
2. Drop a GIF: "Use a PNG, JPEG or WebP picture." Drop a file over 5 MB: "larger than 5 MB".
3. Drop a JPEG, see the preview, type a name, Save. The row shows the picture and the name in all three
   languages.
4. Edit the item → Edit translations → change the Tamil name → Save. It is kept.
5. Edit → Remove → Save. The row shows a cup icon.

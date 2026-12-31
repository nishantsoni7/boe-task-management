# Module dossier 35: Catalog Manager

Written 2026-12-30 with the first build (branch `feat/catalog-manager`). The code is the truth.

## 1. Purpose and users
The product catalogue (the 2026 metal chairs first) is kept in the app instead of a sheet and a design file (owner's
request, 30 Dec 2026: add, change, remove and regroup products, replace photos and change any detail from an admin
section, with the rules that keep every product looking alike). The catalogue is printed from the same data as a PDF
in the "Signature" layout the owner approved the same day. Used by the owner and whoever he grants it to; desktop for
arranging and the PDF, phone for looking things up.

## 2. Status
**Live since 30 Dec 2026 (#1464). Migration `20271091000000` APPLIED 30 Dec 2026 (verified in the migration list).** The Hotel Catalog moved in on 30 Dec 2026 (#1467, live; migration `20271092000000` APPLIED 30 Dec 2026, verified in the migration list; section 5a). Twelve reference chairs were loaded on 30 Dec 2026 (all sections and families created); the owner's designers add the rest with new photos.
**Tables catalogues (section 5b): live since 30 Dec 2026 (#1478); migration `20271094000000` APPLIED 30 Dec 2026 (verified in the migration list).** "Tables Catalog 2026" was loaded on 30 Dec 2026 with twelve reference tables (29 sizes, 27 photos) and the old catalogue's 60 swatches; the owner's designers add the rest with new photos.

**Chairs catalogue, simpler look (section 5c): live (#1481, 31 Dec 2026), no SQL; signed-in try-out owed. Its cover and "How to order" in one colour: branch
`feat/catalog-one-colour`, 31 Dec 2026, no SQL.**

## 3. Pages
- `/catalog-manager` (Products): search, family and status filters (in the URL), Add product, the product dialog
  (every detail, the two photos and their framing), Select mode for many at once (move to family, highlight, shown or
  hidden, Remove; "Show: Removed" restores).
- `/catalog-manager/arrange`: sections, families and the print order. Drag a product, or tap it for Earlier / Later /
  Move to family. Sections and families are added, renamed in place, moved up and down and deleted here; a section's
  intro line, the choices named on its pages and opener photo too.
- `/catalog-manager/photos`: the photo standard, how the app keeps products alike, and the list of photos to fix.
- `/catalog-manager/settings`: draft switch, cover, contacts, About page, colours, order steps, trade terms; Add catalogue.
- `/catalog-manager/preview`: every page as it prints, and Download PDF (the browser's Save as PDF, `lib/savePdf.ts`).
  No module shell on this page, like the quotation's print page.
- `?c=<catalogue id>` picks a catalogue when there is more than one; without it, the first.
- No API routes: the browser reads and writes under row-level security.

## 4. Database (`20271091000000_catalog_manager.sql`)
- `catalog_books` (name, `settings` jsonb), `catalog_sections`, `catalog_groups` (families), `catalog_products`,
  `catalog_photos` (one `front` and one `angle` per product, with `crop` per frame).
- Private bucket `catalog-photos`, JPEG only, 8 MB. A product photo is two files: `<product id>/<uuid>.jpg`
  (longer side 2400 px, for print) and `<same>-s.jpg` (800 px, for lists). Page photos: `book/<book id>/<uuid>.jpg`.
- `catalog_manager_can(action)`; restrictive `module_entry_open('catalog_manager')` gate on all five tables.
- `position` is `double precision`: a move writes one row, between its neighbours (`placeIn`). When neighbours share a
  position (products moved together), the family is renumbered.

## 5. Permissions
`view`, `create` (add a product and its photos), `edit` (everything else). Nobody by default except the Admin role;
granted per person on the Access page.

**Since the Hotel Catalog moved in (30 Dec 2026, `20271092000000`): one switch per section.** `view` is the module's
door. `use_product_catalogues` opens the product catalogue (ticks `create`, `edit`); `catalog_manager_can(action)` now
asks for the door, this section and the action, so `view` alone reads nothing. `use_hotel_catalog` opens the Hotel
Catalog (ticks `make_catalog_pictures`, `approve`). Words: `accessCatalog.ts`; lists: `src/lib/permissions/catalogManager.ts`;
pages: `sections.ts` (`ModuleSectionGuard` in the module's layout). The module opens on the first section a person holds.

## 5a. Hotel Catalog (moved from the Image Editor, 30 Dec 2026)
Owner: "Hotel catalog, chairs catalog, table catalog, we'll all be managing it from here only." The Hotel Catalog is
the same tool as before (dossier 21, sections 14 to 41 describe how it works); only its place and its access moved.
- Pages: `/catalog-manager/hotel` (collections), `/hotel/[id]`, `/hotel/master`, `/hotel/sizes`, in `src/app/catalog-manager/hotel/`.
  `/image-editor/catalog/**` redirects there (`next.config.ts`).
- Menu: one sidebar for the module (`CatalogSidebar` in `CatalogLayout.tsx`) with two groups, "Product catalogues" and
  "Hotel Catalog"; a group is listed only for a person who may open it. The Hotel Catalog pages use `HotelCatalogLayout`.
- Routes keep their address, `/api/image-editor/catalog/**` (nobody sees it; `next.config.ts` traces sharp by that path).
  `authorizeCatalogCaller` asks the Catalog Manager: `HOTEL_CATALOG_NEEDS` with `CATALOG_MANAGER_MODULE_KEY`.
- Unchanged: the `hotel_catalog_*` tables and bucket (closed to the browser), the 2 picture credits a picture costs
  (wallet tool `hotel_catalog`), and the usage report under Image Editor, Picture credits.
- Access was copied person by person by `20271092000000` (what each person held in the Image Editor, as their own
  grants; a team rule is not carried as a team rule). The Image Editor's `use_hotel_catalog`, `make_catalog_pictures`
  and `approve` rows stay in the database, retired: nothing reads them.
- A second product catalogue (tables, for example) is started on Settings, "Add catalogue".
- Rehearsal: `supabase/tests/hotel_catalog_in_catalog_manager_pglite.mjs` (8 checks). Tests: `catalogManager.test.ts`.

## 5b. Tables catalogues (30 Dec 2026)
A catalogue is of **chairs or tables**, chosen when it is created and kept in `catalog_books.settings.kind` (an older
catalogue has none and is chairs). It cannot be changed afterwards. The kind sets the product form, the photo frame and
the pages; the screens, access and data layer are the same. A chairs catalogue is unchanged.

- **One product is one design, with a list of sizes** (`catalog_products.sizes`, jsonb): `{ id, shape, w, d, h, seats }`,
  shape `rect`, `square`, `round` or `bench`, at most 12. `toSizes` cleans what the form sends; `h` is kept for a bench only.
  A matching bench is a row of the same list.
- **Columns reused for a table:** `material` is the Top, `frame` the Base, `height_in` the table height, `extra_spec` more
  rows ("Also in: Oak, ash or teak"). The family's name is the line under the table's name.
- **Photos:** one frame, `wide` 667 × 400 (5:3), for the main photo (`front`) and each size's own photo (role
  `size-<the size's id>`; without one a size shows the main photo). At upload a table photo is put on the page colour and
  padded to 5:3 (`data.ts onPage`), so a cut-out PNG stands on the page with no box and nothing is cut off. A size taken
  off the list takes its photo with it.
- **The paper is `PAGE_COLOUR` #ECE8DF, not the chairs' #ECE7DF:** a JPEG cannot hold #ECE7DF and returns #ECE8DF, which
  showed as a faint box around every picture. Every light page of a tables catalogue uses it.
- **Pages** (`planBook` with the catalogue's settings): cover, about, contents, seating guide, then per section an opener
  and per family a page for every table that has more than one size, a bench or the Highlight tick (`fullPage`), then the
  others six to a page; then Tops and finishes, how to order, the code index (code, model, sizes, page) and the back.
  No visual index. The layout is the version 3 mock-up the owner approved on 30 Dec 2026 ("Build it"): a 272 px text
  column and a 667 px picture column on every page, no bands or boxes, no swatches on a product page (his rule).
- **Swatches** (`settings.finishes`): groups (Wood, Stone, Terrazzo) of `[name, photo path]`, added many at once on
  Settings and stored at 600 px under `book/<book id>/`. Four to a row, nine rows to a page; a long group runs on
  (`finishPages`). New swatches are saved at once; a removed swatch's file is deleted on Save settings.
- **Base colours** are `settings.frame_colours`; the seating guide's three rules are `settings.guide_rules`. The guide's
  drawings (`GUIDE` in `pages.tsx`) are fixed common sizes, drawn to one scale.
- The opener differs from the mock-up: the table stands on a light half, the words on the dark half, because a stored
  photo is on the page colour and cannot sit on a dark page.

## 5c. The chairs catalogue's look (31 Dec 2026)
The owner chose it over many mock-ups on 30 Dec 2026 ("Build improved C"); his rules, so they are not undone:
- **Three chairs to a family page.** Six were too small to read on a phone, four in two rows left too much empty space.
- **Sizes are ordinary lines**, width × depth × height. No large size row, no weight, no colour circles on a product page.
- **One colour on a page.** The mock-up had a dark band behind the lower half of the photos; he turned it down ("I'm not
  liking the dual colour ... not going with my way of minimalistic thing"). The opener, highlight and family pages are the
  light paper from edge to edge, and so are the cover and "How to order" since the same day ("make the cover and How to
  order one colour too"): `panel` in `pages.tsx`. A tables catalogue still has its dark panels (cover, openers, "How to
  order"); he approved those in its own mock-up, so ask before changing them.
- **Not flat either:** the code tag on the photo, the short accent rule, the numbered names with a thin line and the lined
  footer are the design. Do not strip them.
- **Photos:** a grey cement studio, every chair at the same angle, height and floor line. The guide lines in the framing
  tool (`GUIDES` in `parts.tsx`) are where that height and floor are.

How it is drawn: `ChairPhoto`, `Caption` and `ChairFooter` in `pages.tsx`. A box wider than the card frame shows more of the
backdrop at the same height (`widenCrop`), never a larger chair; an upright photo cannot be widened (`widest`). A crop saved
for the old card (180 × 229) is cut to the new shape when it is read (`cropOf`), so nothing had to be framed again.
`weight_kg` stays in the table, unused. A section's `options` decides only the words "Colours", "Frame and weave colours"
or "Colours and fabrics" and whether the material is called Weave.

## 6. Rules
- A product is never deleted: Remove sets `removed_at`. A removed product frees its code; restoring it fails while
  another product holds the code.
- Printed = not removed, not hidden, placed in a family. A family or section with nothing to print is left out.
- Deleting a family or a section leaves its products as "Not placed" (`group_id` null).
- Page plan (`planBook`): cover, about, contents, visual index (24 a page), per section its opener, then per family
  the highlight pages and the family pages (chairs three a page, tables six; a family never ends on one lonely product), how to order, code index
  (42 a page), back cover. Page numbers, contents and both indexes come from it.
- A chair's two frames: card 318 x 420 and highlight 325 x 549 page pixels. A `crop` is the part of the photo a frame shows, as
  fractions of the photo; without one the middle is shown. Boxes of a slightly different shape (index tile, cover)
  take the middle of the card crop (`fitCrop`), so no photo is stretched.
- A photo under 150 dots per inch in its frame is flagged ("too small to print").
- Draft: a strip on every page, and missing details print as [BRACKETS]. Final: both are left out.
- No names, phone numbers or addresses in the code (public repository): they are typed on the Settings screen.

## 7. Notifications
None.

## 8. Planned (not built)
A real QR code on the order and back pages; fabric swatches; a stored PDF with a share link (server-made, the Hotel
Catalog way); a link from a catalogue product to the Showroom product with the same code.

## 9. Traps
- `pages.tsx` is the approved artwork: its style strings are copied as drawn. Check a change against a printed PDF.
- The page undoes the app's global rules inside `.pg` (`pages.module.css`): box sizing, heading letter spacing,
  tabular numerals, and the screen-only `table th` rule (which is `!important`).
- `@page` is set inline on the preview screen: another printed page's own `@page` rule may still be loaded.
- The fonts are the quotation's (`components/quotations/fonts`): Poppins 400 and 500, Gilda Display. There is no 600,
  so bold text in a page is 500.
- The compact form, dialog and filter row are Portfolio's stylesheet (`portfolio.module.css`), imported as is.
- Save as PDF waits at most 20 seconds for photos; on a slow line, scroll the preview to the end first.
- Signed photo links are kept for 50 minutes (`data.ts`), so a save does not make every thumbnail load again.
- HEIC photos cannot be decoded by most browsers; the upload says to use JPG or PNG.
- A table photo is stored at zoom 1 exactly filling its frame, so it can be made larger and moved, never smaller:
  photograph with clear space around the table.
- `Thumb` and `FrameCrop` take the frame from the catalogue's kind (`mainFrame`); a new screen that shows a product
  photo must pass it, or a table is cut to the chair's upright card.

## 10. Tests
`src/lib/catalogManager/catalog.test.ts` (order, crops, the page plan, the form, the migration's text).
`supabase/tests/catalog_manager_pglite.mjs`: the real migration on an in-memory Postgres with stub tables, 13 checks
(run 2026-12-30); that does not prove the real schema. The pages were printed from the 82 chairs' data and compared
page by page with the approved draft PDF (2026-12-30): same 41 pages, same page numbers.
Tables: the same test file (sizes, the wide frame, what a table still needs, the swatch pages, the tables plan), 27 tests
in all; `supabase/tests/catalog_manager_tables_pglite.mjs`, both migrations on PGlite, 7 checks (run 2026-12-30). The
real `CatalogPage` was rendered outside the app with eight sample tables and 64 swatches, in draft and final, and the 15
pages compared by eye with the mock-up (2026-12-30). No screen was opened signed in.
Chairs, the simpler look: 28 tests in all; the real `CatalogPage` was rendered outside the app with the old catalogue's 82
chairs and four samples, 56 pages, in draft and final, and looked at by eye (2026-12-31). A tables catalogue's pages come out
identical to before. No screen was opened signed in.
The sharpness check measures a size's own photo across the 104 px it is printed at (`SIZE_PHOTO_WIDTH`), not across the frame.

## 11. Open items
Signed-in try-out. The other 70 chairs of the old catalogue are NOT loaded, by the owner's choice (30 Dec): designers upload
selected, edited photos instead (the old data stays outside git: `BOE-Development/temporary/catalog-2026/import/`). Missing product data (seat height, weight, stacking, ten sizes),
trade terms, better photos (the ones cut from the old PDF are too small for highlight pages).
Tables: the signed-in try-out. The other 57 designs of the old tables catalogue are NOT loaded: designers add them with
new photos (the load's scripts and data stay outside git: `BOE-Development/temporary/catalog-2026/tables-import/`). In the
reference data the seats, descriptions, section and family names and the "Pedestal 00N" names were written for the draft,
not taken from the old catalogue; its photos are cut from the old PDF and most are too small to print. Not built: a photo of the bench on a table's page (it is a text entry), and an
editor for the seating guide's drawings.

## 12. Recheck before changing
`20271091000000`, `20271094000000`, `src/components/catalogManager/`, `src/lib/catalogManager/`, `src/app/catalog-manager/`.

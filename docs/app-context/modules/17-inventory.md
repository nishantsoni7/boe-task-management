# 17. Inventory (stock for sale)

Verified against checkout `852e0493`. Newest module group member (PR #305 `03a2c60a` + #306 `2dde76a4`, both 2026-10-13).

## 1. Purpose & users

- Furniture stock that is FOR SALE (not the Assets & Access company-asset register): each product has stage in the production pipeline, condition, price, quantity, pictures, and an expected-ready date; salespeople ask to book units for a customer; a Manager confirms/rejects/reverses; stock can be shared to a customer on WhatsApp.
- Roles by permission: Sales/employee = `view` (open module, see every product, request a booking, see/cancel OWN requests). Manager = `create`, `edit`, `delete`, `approve` (all five). Admin role holds all five by `role_permissions` row.
- Go-live recommendation from memory: manager all five, sales `view`, granted in Control Center. Nobody held any `inventory` permission at 2026-10-13 apart from the admin role; whether grants were made since is unknown (unverified, from memory).

## 2. Status at commit 852e0493

- SHIPPED (all three migrations on main, applied to prod 2026-10-13 after dry-run and explicit go-ahead, from memory): `20270313000000_inventory_module.sql`, `20270314000000_inventory_notification_types.sql`, `20270314000100_inventory_booking_notifications.sql`.
- Memory follow-ups: "no notification to the manager on a new request" is now DONE by #306; "removed pictures stay in storage" remains true (see traps).

## 3. Pages and API routes

Pages (`src/app/inventory/`): `/inventory` (StockScreen), `/inventory/[id]` (ProductDetailScreen), `/inventory/[id]/edit`, `/inventory/new` (ProductFormScreen), `/inventory/requests` (RequestsScreen: approvers see every request, others see "My Requests"), `/inventory/notifications` (shared notifications view, category `inventory`).

API routes: NONE. The module is RPC-only from the browser: `src/lib/inventory/api.ts` calls the SECURITY DEFINER functions; pictures upload directly to the Storage bucket.

Layout guard `src/app/inventory/layout.tsx`: (1) signed in, else `/login?redirect=<path>`; (2) `ModuleGuard moduleKey="inventory"` (same guard as every engine-gated module; the launcher card asks the same function).

## 4. Database

Tables (migration `20270313000000`): all with RLS, SELECT policies only for clients, plus RESTRICTIVE `*_module_entry_gate` policies using `module_entry_open('inventory')`; clients cannot write directly.

| Table | Key columns / constraints |
|---|---|
| `inventory_items` | `product_code` text, regex `^[A-Z0-9][A-Z0-9._/-]{0,39}$`, unique among LIVE rows only (`inventory_items_code_live` where `deleted_at is null`); `name` 1-120; `category` optional 1-60; `size_text`, `material` 1-120; `description` <= 1000; `price numeric(12,2) >= 0`; `condition` in new/refurbished/needs_repair/antique; `stage` in raw/in_production/finishing/awaiting_upholstery/under_repair/ready; `expected_ready_on` date (CHECK null when stage = ready); `qty_total` 0..100000; `qty_reserved`, `qty_sold` >= 0; `qty_available` GENERATED = total - sold - reserved; CHECK `qty_sold + qty_reserved <= qty_total` (no oversell); soft delete `deleted_at/by` |
| `inventory_images` | `path` unique, must match `{uploader uuid}/{uuid}.jpg`; `position >= 0`, unique (item_id, position) DEFERRABLE; position 0 = thumbnail; `ON DELETE CASCADE` from item |
| `inventory_bookings` | `request_id` uuid UNIQUE (idempotency key minted by the form); `qty` 1..100000; `customer_name` 1-120; `customer_phone` optional E.164 `^\+[1-9][0-9]{7,14}$`; `note` <= 500; `status` pending/confirmed/rejected/cancelled; requested_by/at; decided_by/at (set together by CHECK); `decision_note` <= 500 |
| `inventory_events` | append-only audit: action in created/updated/deleted/requested/confirmed/rejected/cancelled/reversed, `detail jsonb` |

Functions (all definer, `search_path` pinned, re-check caller; revoked from public/anon, granted to authenticated): `inventory_actor`, `inventory_my_access()`, `inventory_can_upload(name)`, `inventory_save_item(item_id, data jsonb, images text[])`, `inventory_delete_item`, `inventory_request_booking(request_id, item_id, qty, customer_name, phone, note, confirm_now)`, `inventory_decide_booking(booking_id, decision, qty, note)`, `inventory_cancel_booking(booking_id, note)`, `inventory_bookings_list(...)`, `inventory_item_history(item_id, limit 50)`. Notifications (20270314000100): AFTER trigger `inventory_bookings_notify` on `inventory_bookings` calling `inventory_booking_notify()` (definer, same transaction; no execute for anon/authenticated).

Enum values (20270314000000, `ALTER TYPE notification_type ADD VALUE IF NOT EXISTS`): `inventory_booking_requested`, `inventory_booking_decided`. Must be applied before the code or the `type.in.(...)` feed filter gets 22P02.

Module registration inside the migration: `app_modules` (`/inventory`, visibility `live`, sort_order 110), `permission_modules`, `module_permission_actions` (5 actions, default_allowed false), `role_permissions` for role `admin` all true. Mirrors `src/lib/permissions/modules.ts`.

Storage: bucket `inventory-images`, PUBLIC (a client must open the picture from a WhatsApp message), `file_size_limit` 3145728 (3 MB), `allowed_mime_types` = `image/jpeg` only. Policies `inventory_images_insert` / `inventory_images_delete` on `storage.objects`; paths are unguessable and carry no price or customer.

Rollback (documented in the migration header): drop the four tables and `inventory_*` functions, delete the `inventory_images_*` storage policies, empty and delete the bucket, delete module rows.

## 5. Permissions & access

- Module key `inventory`; actions `view`, `create`, `edit`, `delete`, `approve` (`approve` is a custom action registered by the migration; off for everyone until granted).
- `view`: open, see all products, request, see/cancel OWN requests. `create/edit/delete`: the product record (delete is soft; a product with pending requests cannot be deleted). `approve`: see EVERY booking request, confirm/reject/reverse; only approvers may `confirm_now` (`INVENTORY_FORBIDDEN` 42501 otherwise).
- Every write function re-checks; direct table writes are refused; `anon` cannot execute.
- Notification recipients: all active approvers (Admin role or `inventory:approve`) except the requester.

## 6. Business rules

- Quantities: a request RESERVES units immediately (so two salespeople cannot promise the same chairs). Confirm moves reserved -> sold. Reject/cancel gives reserved back. Reversing a confirmed booking (approvers only, reason required: "Say why the sale is being reversed") gives sold units back and logs `reversed`. An approver may confirm with a CHANGED quantity.
- Insufficient stock: `INVENTORY_INSUFFICIENT: Only N available right now` (22023). Same `request_id` retry returns the first booking; reusing a request_id for a different item/qty/user is refused.
- Manager "confirm now" sale (asker and decider) notifies nobody.
- Notification routing: new PENDING request -> every active approver except requester; Confirmed/rejected -> the requester unless they decided it; cancelled by someone else (manager cancelling a pending request, or reversing a confirmed sale) -> the requester; withdrawing your own request tells nobody. `entity_id` = booking id; link opens Booking Requests (approvers) or My Requests; `is_push_sent` true (in-app only). Category `inventory`.
- Stage pipeline (order a piece travels) with default lead-time days offered in the form: raw 30, in_production 21, finishing 10, awaiting_upholstery 7, under_repair 14, ready 0 (`STAGES` in `constants.ts`); the manager overrides per piece. Screens show "ready in about N days".
- Images: max 8 per product (`MAX_IMAGES`), JPEG only, 3 MB each, first = thumbnail. `images.ts` `toJpeg()` re-draws every picture on a canvas, longest edge capped at 1600 px (`MAX_EDGE`), JPEG quality 0.86, so 4-12 MB phone photos fit the 3 MB bucket limit.
- Product code unique among live products only; a deleted code can be reused; bookings keep history.
- WhatsApp share (`src/lib/inventory/whatsapp.ts`): `buildShareMessage()` is plain text with `*bold*` name, Code, Category, Size, Material, Condition, Status (`readyText`), optional Price (`includePrice`; "each" when qty_total > 1), Available N or "Currently sold out", description, then up to 4 picture links last (first link builds the WhatsApp preview card). `waDigits()` normalises Indian mobiles (`[6-9]\d{9}`, optional 0 or 91 prefix) else international `+` numbers 8-15 digits. `waLink()` -> `https://wa.me/<digits>?text=...`; `sharePhotoAndText()` uses the phone share sheet with the actual photo, falling back to `waLink`.

## 7. Key components & lib files

`src/components/inventory/`: StockScreen, ProductCard, ProductDetailScreen, ProductFormScreen, RequestsScreen, sheets.tsx, parts.tsx, ImageUploader, `inventory.module.css`. `src/lib/inventory/`: api.ts, constants.ts (vocabularies and types), errors.ts, filters.ts, format.ts, images.ts, whatsapp.ts. Phone-normalising SQL helper `normalize_lead_phone(text)` (from Exhibition Leads migration) is a hard dependency.

## 8. Decisions made & why

- Public bucket so customers can open pictures from WhatsApp; unguessable paths with no price/customer.
- Reserve-on-request to prevent double promises; `qty_available` computed by DB, never typed.
- Soft delete; code unique among live products only.
- Separate `approve` action (instead of `manage`) so sales see only their own requests.
- Notification trigger sits on `inventory_bookings` (same transaction) rather than app code; booking functions untouched.
- `request_id` idempotency for double taps.

## 9. Known traps, gotchas, unfixed defects

- Adding a migration or module breaks about 15 pin tests (one line each) and the `expenseSurfaces` allowlist (add a set + migration skip + `supabase/tests` regex); a `check (action in (` on a column named `action` is picked up by `orderActivityActions.test` (note `inventory_events.action`).
- Enum first, then code: a missing enum value returns 22P02 for the feed filter. Local replay enums lack five system types (`escalation` etc.); add them locally or the shared feed errors. Local `notifications` has no RLS, prod does.
- Removed pictures stay in storage (no cleanup path) (from memory).
- Public bucket: anyone with a URL can open a picture; do not put customer or price info in paths or images.
- Pane phone-emulation screenshots are cropped; use headless Chrome CDP for mobile checks (from memory).
- Depends on `normalize_lead_phone`, `module_entry_open`, `resolve_permission`, `set_updated_at` (migration begins with a DEPENDENCY MISSING check).
- Phone in bookings must be stored E.164 (`+` prefix) or the CHECK fails; the function normalises first.

## 10. Tests that guard it

- `src/lib/inventory/inventory.test.ts`, `migration.test.ts` (migration contract), `notifications.test.ts`. Run: `npx tsx --test src/lib/inventory/*.test.ts`.
- SQL (disposable DB): `supabase/tests/inventory_module_suite.sql`, `inventory_notifications_suite.sql`.
- Pin tests that enumerate migrations/modules (see traps); `permissions:check` (`npm run permissions:check`) must stay in sync with `modules.ts`.

## 11. Open items / next planned work

- Grant permissions in Control Center (manager five; sales `view`) if not done (unverified).
- Picture cleanup for removed images; storage orphan policy.
- No dedicated docs page exists under `docs/Module Docs` for Inventory (this file is the reference).

## 12. Recheck before changing this module

- Read: `supabase/migrations/20270313000000_inventory_module.sql` (header explains the numbers), `20270314000100_inventory_booking_notifications.sql`, `src/lib/inventory/constants.ts`, `api.ts`, `src/lib/permissions/modules.ts` (inventory block).
- Query: `supabase migration list --linked`; `select * from role_permissions rp join permission_modules pm ... where module_key='inventory'` and `employee_permission_overrides` to see who holds which action.
- Run: `src/lib/inventory/*.test.ts`, `npm run permissions:check`, the two SQL suites on a disposable DB, and the migration-pin tests when adding a migration.

## 13. Two prices (migration 20270408000000, branch feat/inventory-standard-retail-price)

- `inventory_items.price` = STANDARD price (product with basic packaging; column unchanged). New `retail_price` = RETAIL price (taxes, transportation and packaging included), NOT NULL, CHECK `retail_price >= price`; existing rows backfilled retail = price, so the manager must set real retail prices.
- `inventory_save_item` requires both (`price`, `retail_price`); `inventory_bookings_list` returns both. UI shows both everywhere; sort, stats value, booking totals and the WhatsApp "Price" line use the RETAIL price.
- Applied to prod 2026-10-22; SQL suites pass on a disposable DB.

- **One read of your own row (2026-11-12, #711 merged as `72c57977`, no SQL).** `useInventory` (every Inventory screen) reads the profile through `profileQueryOptions`. The cached copy is the one the module shell already loaded through `usePermissionContext`. Before this, each screen read the signed-in person's `users` row again, mostly with `USER_PROFILE_COLUMNS`. No screen used a field outside the 8 shared columns.

## 14. Fabric Library: BOE Standard catalogs (owner, 14 Dec 2026; branch `feat/fabric-library`; migration `20271019000000_fabric_library.sql`, APPLIED 14 Dec 2026 16:56 IST after a verified backup)

The owner asked for a place to upload BOE Standard fabric catalogs (catalog name, fabric code, photo, price) that Quotations picks from: first the catalog, then the code, with the photo to make sure it is the right fabric. Rates can change for a whole catalog at once or for single codes. The owner's answers: name it **Fabric Library**; the rate is **the rate for the client** (whole rupees per metre, before GST); uploads are done by whoever is given the right (for now the social media person who does the shoots, the owner and Nitish).

- **Pages.** `/inventory/fabrics` (`FabricLibraryScreen`): catalog cards with a 4-photo mosaic, rate, shade count and a search over catalog names and shade codes. `/inventory/fabrics/[id]` (`FabricCatalogScreen`): the shade grid. A click on a shade opens its details in a bigger pop-up (19 Dec, see the last point of this section); a manager ticks the circle on the photo to select shades; a bar then offers Edit (one shade), Change their rate, Catalog rate, Hide/Show to sales and Remove. The sheets are in `FabricSheets.tsx`: `CatalogSheet`, `RateSheet` (previews every change with `rateSummary`, which mirrors the SQL, and shows the rate history), `AddShadesSheet` (drop up to 300 photos; `F18.jpg` or `F18 Emerald.jpg` gives the code and colour, `codeFromFileName`; camera names like `IMG_2041` are left for typing; paste Code/Colour/Rate columns from Excel; a code already in the catalog replaces its photo only when ticked) and `ShadeSheet`. Sidebar entry "Fabric Library" in `InventoryLayout`.
- **Tables.** `fabric_catalogs` (name unique among live rows, type, supplier, details, `rate`, `shown_to_sales` default off), `fabric_shades` (code unique per catalog ignoring case, colour, `photo_path`, `own_rate` null = the catalog rate, `shown_to_sales` default on), `fabric_events` (history: `kind` + `detail` jsonb). All soft-delete. Clients can only SELECT; every write is a SECURITY DEFINER function: `fabric_save_catalog`, `fabric_remove_catalog`, `fabric_add_shades`, `fabric_update_shade`, `fabric_change_shades`, `fabric_set_rates`.
- **Who sees what.** Read: anyone who can open Inventory **or** Quotations sees catalogs and shades shown to sales; managers also see hidden ones and the history. Write: the new protected action **`inventory.manage_fabrics`** (deny by default, Admin on; needs `view`). `inventory_my_access()` returns `manage_fabrics`.
- **Rates.** `fabric_set_rates(catalog, shade_ids | null, 'set' | 'percent' | 'clear', value, include_own)`. Whole catalog: set or move the catalog rate; own rates stay unless `include_own` (set → cleared, percent → moved by the same %). Chosen shades: set gives an own rate (null when it equals the catalog rate), percent works from the shade's current rate, clear goes back to the catalog rate. Percent -90 to 500, rounded to whole rupees.
- **Photos.** Public bucket `fabric-swatches`, JPEG only, 3 MB, `{uid}/{uuid}.jpg` (resized to 1600 px on the device by `toJpeg`). Only managers can upload; a file can be deleted by its uploader only while no shade uses it.
- **Proof.** `src/lib/inventory/fabrics.test.ts` (file names, rate plan, error words, migration contract). The migration was run on the live database inside a transaction that was rolled back, signed in as an admin and as a plain user: rights, refusals, duplicate codes, the three rate modes, hidden shades and history behaved; nothing was left behind (tables 0, bucket 0, action 0, functions 0).
- **Rollout.** Backup 14 Dec 16:46-16:56 IST (305 tables, 489,946 rows, 0 errors), migration applied 16:56 IST by `db push` (only file pending), read back: 3 tables with RLS, bucket, action + Admin grant, 11 functions, 5 policies, history row present. Then merge. Then grant `inventory.manage_fabrics` (and `inventory.view`) in Control Center to the people who upload.
- **Rollback.** Revert the code; `drop table fabric_events, fabric_shades, fabric_catalogs`, drop the `fabric_*` functions, the bucket and its two policies, the `manage_fabrics` rows, and restate `inventory_my_access` from `20270313000000`.
- **Phase 3 is Fabric Stock, §15.**
- **Indoor / Outdoor (owner, 15 Dec 2026; branch `feat/fabric-indoor-outdoor`; migration `20271020000000_fabric_indoor_outdoor.sql`, APPLIED 15 Dec 2026 10:42 IST after a verified backup).** `fabric_catalogs.use_for` is `'indoor' | 'outdoor' | 'both'` (not null, default `'indoor'` for rows made before it). The catalog form asks "Used for" (Indoor / Outdoor / Indoor & outdoor) and a new catalog cannot be saved until one is picked; `fabric_save_catalog` refuses a missing or unknown value ("Choose Indoor, Outdoor or Both") and logs it in `catalog_updated`. The library and the quotation picker have an All / Indoor / Outdoor filter (`FabricUseFilter.tsx`, `fitsUse`): a "both" catalog shows under either. Each catalog card, the catalog page and the picker rows show the label (`fabricUseLabel`). Set per catalog, not per shade: a catalog book is one kind. Rehearsed on the live database in a rolled-back transaction (missing and wrong choice refused, create and edit kept, a non-manager reads it); nothing left behind. Rollback: revert the code, restate `fabric_save_catalog` from 20271019000000, `alter table fabric_catalogs drop column use_for`.
- **AI colour names (owner, 15 Dec 2026: "the person will upload the fabric image with code and Catalog name but the colors are not mentioned so that AI should self identify and mention it"; branch `feat/fabric-ai-colours`, no SQL).** In Add shades, every new row whose colour is empty (not typed, not in the file name, not pasted) is sent as a 320 px JPEG thumbnail, 20 per request, to `POST /api/inventory/fabrics/colours`; the names fill the Colour boxes ("Naming colour…" meanwhile) and the person can change them before Add. A colour already there is never replaced; Add waits until naming ends; "Name colours with AI" retries. The route: signed-in, `fabric_can_manage()` must be true, at most 20 JPEG thumbnails, 600 a minute per person (per server instance), one call to `claude-opus-5-5` (env `FABRIC_COLOUR_MODEL` overrides) at effort `low` with structured output and the server-side refusal fallback (`fallbacks: "default"`); `parseColours`/`cleanColour` (`src/lib/inventory/fabricColours.ts`) keep only letters, spaces, `-` and `&`, 40 at most. Writes nothing to the database; bills the ANTHROPIC_API_KEY credit (about 150 tokens a thumbnail: roughly $0.18 for 300 photos). One live call with six sample swatches answered Burgundy, Emerald, Navy, Mustard, Dusty rose, Charcoal. Proof: `fabricColours.test.ts`.
- **Shade pop-up (owner, 19 Dec 2026: "in case someone clicks on that particular Fabric code, it should open in a bigger pop-up and show the details of the fabric"; branch `feat/fabric-shade-popup`, no SQL).** On `/inventory/fabrics/[id]` a click anywhere on a shade opens the shared `Sheet` (wide): the photo large (a click on it opens the full photo in a new tab), then Code, Colour, Catalog, Used for, Fabric type, Rate per metre (marked "own rate" when the shade has one) and, for managers, "Hidden from sales". Managers also get **Edit**, which opens `ShadeSheet`. This is for everyone who can read the catalog; before it, people without `manage_fabrics` got the photo in a new tab. Because a click now opens the pop-up, selecting moved to a tick circle in the top corner of each photo (owner's choice; shown only with `manage_fabrics`; 44 px touch area); the hint reads "Tick shades to select them". The card is a `div` holding two buttons (`.shadeOpen`, `.tick`), not one button. Supplier is not in the pop-up. No test added (layout only); not seen in a browser before the pull request. Merged 19 Dec 2026 11:12 IST (#1311, `76fb031c`). **Previous / next (owner, same day; branch `feat/fabric-shade-arrows`, no SQL):** round arrows on the left and right of the photo, and the left / right keys, step through the shades in the order the grid shows them (search and "Own rate only" applied); the arrows are disabled at the first and last shade; the line under the title says "3 of 15". Merged 19 Dec 2026 11:21 IST (#1314, `1e1789ce`). **Swipe (owner, same day; branch `feat/fabric-shade-swipe`, no SQL):** on a phone a sideways swipe on the photo does the same as the arrows (left = next, right = previous; over 50 px and clearly sideways, the rule of the Inventory `Lightbox`); the photo area has `touch-action: pan-y` so the pop-up still scrolls up and down.

## 15. Fabric Stock: stock fabrics from the Base44 ERP (owner, 16 Dec 2026; branch `feat/fabric-stock`; migration `20271024000000_fabric_stock.sql`, APPLIED 16 Dec 2026 06:23 IST after a verified backup)

- **Owner's decisions (16 Dec 2026).** Sync once a night plus a manager's **Sync now**; BOE One never writes to Base44 (holds live only in BOE One); no Excel stock upload while waiting for the API. Holds (piece 2, not built): start when metres are entered in a quotation; released when the quotation is deleted or lost, the fabric is changed, or after 15 days with no PI; kept from the PI until the order.
- **Piece 1 (this branch).** Page `/inventory/fabric-stock` (`FabricStockScreen`, sidebar "Fabric Stock"): cards with the ERP photo, code, name · colour, rate per metre, quantity with unit, a "Not in ERP" pill; search over code, name and colour; In stock / All (in stock = still in the ERP and quantity unknown or above 0). Under the title, `syncLine` says when the last pull ran and what it did. Until the first successful pull the page says "Not connected to the ERP yet".
- **Tables.** `fabric_stock_items` (one row per ERP record, `erp_id` unique; `code`, `name`, `colour`, `photo_url` https only, `rate`, `quantity`, `unit`; `raw` = the whole ERP record and `raw_hash`; `in_erp` false once the record is gone from the ERP, never deleted). `fabric_stock_syncs` (trigger nightly/manual, who, status running/ok/failed, seen/added/changed/gone, error). RLS forced; clients only SELECT (items: Inventory or Quotations entry; syncs: Inventory). Only the service role writes.
- **Sync.** `/api/inventory/fabric-stock/sync`: GET = Vercel Cron `30 20 * * *` (02:00 IST) with `CRON_SECRET`; POST = Sync now, signed in and `fabric_can_manage()`. `src/lib/inventory/fabricStockSync.ts` reads `GET https://app.base44.com/api/apps/{BASE44_APP_ID}/entities/{BASE44_FABRIC_ENTITY}/v2/list?limit=5000[&cursor=]` with `Authorization: Bearer {BASE44_API_TOKEN}` (a read-only personal access token; Base44 retired account API keys in Oct 2026), waits once on 429/503, stops at 100,000 records. A run that is already going (started under 10 minutes ago) makes the next one answer busy. An empty answer while rows exist fails rather than marking everything gone. With any of the three variables missing both calls answer `not_set_up` and write nothing.
- **Field names are guessed** (`FIELD_NAMES`, first present wins: code/fabric_code/item_code/sku, name/fabric_name/title/catalog…, colour/color/shade, photo/image/images…, rate/price/…per_metre, quantity_available/available/quantity/qty/stock/metres, unit/uom). Correct them once Nitish sends his and press Sync now: `raw` already holds every field.
- **Open.** Nitish: app id, entity name, field names, read-only token (the owner puts it in Vercel), whether the price is the client rate or our cost. Piece 2: the quotation "Pick from stock" and holds, built on real data.
- **Proof.** `src/lib/inventory/fabricStockSync.test.ts` (mapping, plan, paging with a fake Base44, token never in the URL or errors, sync line, migration contract, cron). The migration was run on the live database inside a rolled-back transaction: a non-manager reads both tables, cannot insert; nothing left behind.
- **Rollout.** Backup 16 Dec 06:17-06:22 IST (308 tables, 491,641 rows, 0 errors); `db push` 06:23 IST (only file pending); read back: both tables, RLS forced, 2 policies, clients cannot insert, recorded in schema_migrations.
- **Rollback.** Revert the code and the cron; `drop table public.fabric_stock_syncs, public.fabric_stock_items`.
- **19 Dec 2026: switched to Nitish's own stock feed (branch `feat/fabric-stock-erp-feed`, no SQL).** Nitish answered the 16 Dec brief with "BOE-One stock fabric feed and screen guide v2" (18 Dec): a read-only link that returns stock fabric ROLLS only, with its own key, in place of a Base44 personal token. The three `BASE44_*` variables and the guessed `FIELD_NAMES` are gone.
  - **Connection.** `GET {ERP_STOCK_FEED_URL}?limit=5000[&cursor=]` (today `https://boeapp.base44.app/functions/stockFabricFeed`) with `Authorization: Bearer {ERP_STOCK_FEED_KEY}` and `Accept: application/json`; answers `{ items, next_cursor, has_more }`; about 430 rolls, one page. 30 s per call. 401/403 = "the ERP refused the key", nothing changed. 400 on a cursor = start again from the first page, once. 429/5xx = wait Retry-After (else 60 s, at most 60 s) and try once more, else fail with nothing changed. The route's `maxDuration` is 150 s to allow that one wait. The key is never in a link, log or error. `feedConfig` needs both variables and an https link, else `not_set_up`.
  - **Mapping (one row per roll, `erp_id` = the feed's `id`).** `code` = `roll_id` (e.g. 1001-2), `name` = `fabric`, `colour` = `shade_name` (else `colour_family`), `quantity` = `meters`, `unit` = `unit` (else m), `photo_url` = `catalogue_swatch_photo`, else `swatch_photo`, else `colour_tile`. `rate` is always empty: the feed sends no price. `raw` keeps every field (`received_as`, `material`, `colour_family`, `colour_code`, `catalogue_name`, `swatch_code`, `rack`, the photos, `updated_date`) for piece B. `rack` is for staff only and must never reach the screen or the client PDF (Nitish).
  - **Gone rolls (owner, 19 Dec).** A roll missing from the feed is issued, used up or on a project: not an error. Its row is kept with `in_erp = false` and the page hides it (`fetchStock` reads `in_erp = true` only); it comes back with the same `erp_id` when the roll returns to a rack. The In stock / All switch, the "Not in ERP" pill and the rate line were removed. The empty-feed safeguard stays.
  - **Owner steps.** In Vercel (Production): `ERP_STOCK_FEED_URL` and `ERP_STOCK_FEED_KEY` (the key from Nitish, privately; never in chat). Remove the `BASE44_*` variables if they were ever added. Then Sync now: expect about 430 rolls; compare five with the ERP (Fabric Entry > Rolls > Stock Rolls).
  - **Next (piece B, owner 19 Dec).** The stock screen of Nitish's guide section 9 (Type / Stock / catalogue / Colour with near families / Meters filters, Meters available card, list with tick boxes, "Download catalogue (N)" client PDF) in BOE One's own Inventory look, not the ERP's colours. Built after the five-roll check.
  - **Proof.** `src/lib/inventory/fabricStockSync.test.ts` (17 tests: a roll as the guide describes it, photo order, every error rule with a fake feed, key never in the link or errors, page hides gone rolls and never names the rack).

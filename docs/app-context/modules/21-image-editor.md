# 21. Image Editor (Studio Image prototype)

Verified against checkout `852e0493`. Module key `image_editor`, route `/image-editor`. Long-form design record: `docs/Module Docs/IMAGE_EDITOR_PROTOTYPE.md` (787 lines; accurate against the code sampled here). `assets/image-editor/README.md` explains the reference file.

## 1. Purpose & users

- One page, one job: an employee uploads one to five factory-background furniture photographs and gets back catalogue-style studio images (square 1440x1440 PNG), downloadable as PNG, JPG or WebP.
- Pipeline: Bria Product Shot (studio look from the ORIGINAL photograph + an approved reference image) -> local reframe -> SeedVR2 upscale -> local preservation gate -> normalise to exactly 1440 x 1440.
- Users: holders of `image_editor.view` (open module, see Recent results) and `image_editor.create` (display "Use": press Generate; each press = two paid provider requests). Admin by role default. Results are private to their creator; administrators cannot see others' results.

## 2. Status at commit 852e0493

- SHIPPED as a "prototype", visually accepted for an application trial on a live Irvine chair run (doc). Registered module (`20261020000000`) and result history (`20261022000000`).
- Daily cleanup cron is configured in `vercel.json` (`/api/image-editor/cleanup` at `0 3 * * *`, i.e. 03:00 UTC). Whether `CRON_SECRET` and `FAL_KEY` are set in Vercel production, and whether the reference PNG is uploaded to the private `image-editor` bucket, is not verifiable from the repo (unverified).
- `vercel.json` also pins `regions: ["bom1"]` (Mumbai, near Supabase; hnd1 until 29 Nov 2026).

## 3. Pages and API routes

- Page: `/image-editor` (`page.tsx` + `QueueList.tsx`, `ResultCard.tsx`, `HistoryPanel.tsx`), layout `ModuleGuard` (module entry) and shell `src/components/layout/ImageEditorLayout.tsx`.
- API (`src/app/api/image-editor/`):

| Route | Verb | Purpose |
|---|---|---|
| `studio` | POST | auth, per-user rate limit 6/min (`RATE_LIMIT_MAX = 6`, in-memory), validation, then the two provider calls with reframe and gate between; `runtime nodejs`, `maxDuration 60`; saves the master to history; returns the image and verdict header |
| `convert` | POST | re-encode a finished image for download (sharp); never calls fal, holds no provider key |
| `results` | GET | list own results, newest `HISTORY_PAGE_SIZE = 50`, filter `kept OR expires_at > now()`; one-hour signed URLs after ownership check |
| `results/[id]` | PATCH / DELETE | Keep/Unkeep (`kept` boolean) / owner delete (object first, then row); other person's id answers 404 not 403 |
| `cleanup` | GET | nightly sweep; Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; `runtime nodejs`, `dynamic force-dynamic`, `maxDuration 60` |

`next.config.ts` `outputFileTracingIncludes`: `/api/image-editor/studio` ships `./assets/image-editor/**` (and sharp libvips); `/api/image-editor/convert` ships `@img/sharp-libvips-linux-x64`.

## 4. Database

- Table `public.image_editor_results` (`20261022000000`): `user_id` FK `users(id)` ON DELETE RESTRICT (NOT cascade, see traps), object key `<user_id>/<result_id>.png` (first segment load-bearing: storage policies parse it), source file NAME (photo itself never stored), verification verdict carried unchanged, `kept boolean`, `created_at`, `expires_at` default `now() + interval '7 days'` (set by the DB, never by the app). Indexes `image_editor_results_user_created_idx`, `image_editor_results_due_idx`.
- Policies: `image_editor_results_select_own` (owner AND `kept OR expires_at > now()`), `insert_own`, `update_own`, `delete_own` (owner only, no admin branch), RESTRICTIVE `image_editor_results_module_entry_gate` (`module_entry_open('image_editor')`, first use of that gate for this module). Storage policies on `storage.objects`: `image_editor_results_storage_select/insert/delete` (no UPDATE: a master is written once).
- Bucket `image-editor-results`: private, PNG only, 15 MB limit (`HISTORY_BUCKET`). A second private bucket `image-editor` (name overridable by env `IMAGE_EDITOR_REFERENCE_BUCKET`) holds `studio-reference.png`, created by hand per environment (no migration).
- Registration `20261020000000_register_image_editor_module.sql`: rows in `app_modules` and `permission_modules`, actions `view` and `create`, admin role defaults; the employee-permission route renames `create` to "Use" for this module only (the label map lives in the Control Center employee route; `permission_actions.display_name` is global).
- Migration list: `20261020000000_register_image_editor_module`, `20261022000000_image_editor_result_history`. Apply state: both on main and live (feature in use); exact apply confirmations not recorded in memory (unverified).
- Env vars: `FAL_KEY` (required for generation; server only, never `NEXT_PUBLIC_`), `CRON_SECRET` (required for cleanup; unset => cleanup answers 503 and deletes nothing), optional `IMAGE_EDITOR_REFERENCE_BUCKET`, optional `FAL_BILLING_KEY` (a SEPARATE fal key with the BILLING read-only preset; only the Picture credits page uses it, to show what is left in fal; unset => "Not connected").

## 5. Permissions & access

- `image_editor.view` = module entry, listing, Keep/Unkeep, delete of own results, downloads (re-encode). `image_editor.create` = Generate only. Both denied by system default, true for admin role.
- "Use without View is dormant": `deriveImageEditorCapabilities` (`src/lib/permissions/imageEditor.ts`) reports `canGenerate` only when BOTH are allowed; the studio route checks the same pair server-side.
- Reading/keeping/deleting need only `view`, so a person whose Use was withdrawn can still reach and delete their own work.
- API routes use the SERVICE ROLE; the `.eq('user_id', ...)` on each statement IS the authorization (RLS only protects the table and bucket from other callers).
- Cleanup endpoint is authorized by shared secret (`timingSafeEqual`), not a user.

## 6. Business rules

- Upload limits: JPG/PNG/WebP, `MAX_SOURCE_IMAGE_BYTES = 10 MB`, one to five per queue; provider ceiling 12 MB (`PROVIDER_MAX_IMAGE_BYTES`); image up to 8192 px (`prepareSource`).
- Queue: five max; nothing sent on selection; one request at a time in order; one failure never costs a success; retry is manual; double-press guard is a ref; six rapid presses on a two-image queue = exactly two requests.
- Cost: one Generate = TWO billable requests per photograph, never more; NO retry in the adapter, even on timeout (a request that may have been billed must not be billed silently again); `@fal-ai/client` deliberately NOT a dependency (its `run()` retries up to 3 times on 429/502/503/504); transport is plain `fetch` to `https://fal.run/<model id>` with `Authorization: Key <key>`. Everything refusable is refused before the paying call (missing reference, missing key, over-12MB image); a CONFIRMED stage-one preservation failure stops before the upscale (one request, not two).
- Models: `fal-ai/bria/product-shot` (original photograph as `image_url`, approved reference as `ref_image_url`, no `scene_description`, `placement_type manual_placement`, `manual_placement_selection bottom_center`, `shot_size [1000,1000]`, `num_results 1`, `fast true`, `optimize_description false`) and `fal-ai/seedvr/upscale/image` (`noise_scale 0`, PNG, `upscale_factor 1.44`). Timeouts: provider 45 s (`PROVIDER_TIMEOUT_MS`), hosted-result download 8 s (`RESULT_FETCH_TIMEOUT_MS`); result hosts allowed: fal.media, fal.ai, fal.run; result sanity cap 32 MB.
- Reframe: product placed at ~53% of frame height (band 52-55%); final exactly 1440 x 1440 (`normaliseSquare`: exact 1440 delivered; other square => Lanczos resize; not square => refused).
- Preservation gate (`preservationGate.ts`, local measuring only): aspect ratio tolerance 12%; structure overall floor 55% of original density; under-seat structure band 0.42-0.95 of product height; extremities (touching edge); framing band. Thresholds deliberately loose; when product location is not decidable (cluttered background measure up to 83% area) the verdict is "could not verify", not failure. Outcomes: passed / not verified / confirmed failure (422 `noRetry`).
- History: private to owner, 7 days (`RETENTION_DAYS`) from generation, Keep holds indefinitely, Unkeep restores the ORIGINAL window (so unkeeping a past-window result makes it due at once and the page warns), Delete is real (object + row), expired = unreadable at DB level (both SELECT policies), uploaded photograph never stored.
- Sweep: oldest first, batch `CLEANUP_BATCH_LIMIT = 500`, sequential, object-first then row; failure leaves the row due for tomorrow.
- Member deletion: `POST /api/permanently-delete-user` empties this history FIRST (list rows, delete object then row; then remove any leftovers under the `<user_id>/` prefix) and aborts the whole deletion if it cannot; FK is RESTRICT for that reason.
- Download formats via `downloadFormats.ts`/`imageFormats.ts`: PNG, JPG, WebP (re-encoded by sharp in `convert`).
- Errors shown (no provider text ever reaches browser or logs): not configured (200 `configured:false`), key refused 503, out of credit 503, bad image 422, moderation 422, rate limited 429, timeout 504, empty result 422, not preserved 422, wrong-shape upscale 422, else 502.

## 7. Key components & lib files

`src/lib/imageEditor/`: validation.ts, prepareSource.ts (sharp, server only), falRequest.ts (transport + failure classification), briaProductShot.ts, seedvrUpscale.ts, studioReference.ts (local file then private bucket; cached per root), generatedProduct.ts (edge-energy product finding, reframe plan), preservationGate.ts, verification.ts (wire format of verdict, client-safe), studioMaster.ts, queue.ts, downloadFormats.ts, imageFormats.ts, shadowLift.ts, retention.ts, history.ts (+ historyServer.ts `serviceClient`). Permissions `src/lib/permissions/imageEditor.ts`. `scripts/image-editor-smoke.mjs` (one real, CHARGEABLE run from the command line). Reference asset `assets/image-editor/studio-reference.png` (gitignored; README tracked).

## 8. Decisions made & why

- Bria on the ORIGINAL photograph, not a prepared cut-out: the cut-out version turned thin spindles into an opaque mass (six paid experiments in the doc); pixel identity is not available, so a gate substitutes.
- No retry, no SDK: avoid silent double billing.
- Expiry enforced on READ (privacy does not depend on the cron); cron only reclaims bytes.
- Reference image in a private Supabase bucket (a git clone deployment has no gitignored file); no new Vercel env var needed.
- Plain `GET` for cleanup because Vercel Cron only uses GET.
- Object-first-then-row everywhere (a row is the only record of where an object lives).
- Module-scoped label "Use" for the shared `create` action.

## 9. Known traps, gotchas, unfixed defects

- CRON_SECRET must be set in Vercel (not only `.env.local`) or expired files are hidden but never reclaimed.
- The reference PNG must exist in the private `image-editor` bucket in each environment, or every generation fails "reference not installed" (before any billable call).
- Direct-client trap: SELECT policy applies to any statement that reads the row, so unkeeping an expired kept result with a user token is refused; the app does it with service role (and "unkeeping an expired result deletes it").
- Rate limiter is in-memory per instance (6/min), not global.
- A gate result of "inconclusive" is not a failure; do not tighten thresholds without re-running the Irvine acceptance.
- `sharp`/libvips must be traced into the functions (`outputFileTracingIncludes`); changing function names in next.config breaks tracing.
- Pre-existing note from the module doc: a single accepted live run does not prove the mechanism; automated comparison has a blind spot (doc section "The measurement's blind spot").
- Provider text is never logged; do not add logging of data URIs, keys or images.
- Deletion order matters; `ON DELETE CASCADE` on `user_id` would strand bucket objects.
- Edge cost risk: SeedVR upscale timing (45 s provider timeout + 8 s download inside a 60 s function) leaves little slack; raising either needs a longer `maxDuration` plan.

## 10. Tests that guard it

- `src/lib/imageEditor/*.test.ts`: briaProductShot, falRequest, generatedProduct, history, imageFormats, prepareSource, preservationGate, queue, retention, seedvrUpscale, shadowLift, studioMaster, studioReference, validation, verification (one test asserts a single call site per stage and neither inside a loop). `src/lib/permissions/imageEditor.test.ts`.
- SQL: `supabase/tests/run_image_editor_result_history_suite.sh <psql-host> [port]` builds a disposable `boe_image_editor_history` DB from `_image_editor_result_history_shaped_schema.sql`, applies the migration verbatim and probes policies (owner/other/expired/kept/module-entry/RESTRICT); never talks to a linked project. `image_editor_result_history_assertions.sql`.
- Run: `npx tsx --test src/lib/imageEditor/*.test.ts`. Do not run `scripts/image-editor-smoke.mjs` unless you intend to be charged.

## 11. Open items / next planned work

- Confirm production env (FAL_KEY, CRON_SECRET, reference bucket) and that the cron actually runs (Vercel Cron logs).
- Possible wide-rollout questions: granting `create` per employee. Cost monitoring is now the Picture credits wallet (section 13).
- Picture credits, later (owner, 18 Nov 2026): an alert at 80% of the team pool; Star Seller credits automatic from the Scoreboard (`scoreboard_star_seller`; the Scoreboard is paused for the team); reuse of an already-cleaned picture for the same product; a one-tap "ask a founder for credits".

## 12. Recheck before changing this module

- Read: `docs/Module Docs/IMAGE_EDITOR_PROTOTYPE.md` (Authorization, Recent results, Configuration), `src/app/api/image-editor/studio/route.ts`, `cleanup/route.ts`, `20261022000000_image_editor_result_history.sql`, `vercel.json`, `next.config.ts` tracing block, `src/lib/imageEditor/falRequest.ts`.
- Query: `select count(*) filter (where kept), count(*) filter (where expires_at < now() and not kept) from image_editor_results` (should be ~0 overdue-unkept after the nightly run); bucket objects vs rows reconciliation.
- Run: imageEditor tests, the history SQL suite on a disposable DB; Vercel Cron manual invoke with the secret only on a preview.

- **One read of your own row (2026-11-12, #711 merged as `72c57977`, no SQL).** `/image-editor` reads the profile through `profileQueryOptions`. The cached copy is the one the module shell already loaded through `usePermissionContext`. Before this, each screen read the signed-in person's `users` row again, mostly with `USER_PROFILE_COLUMNS`. No screen used a field outside the 8 shared columns.

## 13. Picture credits: the wallet and the tracking page (PR #932 merged as `c7f03dcd` 18 Nov 2026, migration `20270808000000` APPLIED 18 Nov 2026; limits OFF)

**What it is.** Every paid picture press takes credits from a wallet BEFORE the paid fal call: Studio Image (1 credit), Edit PI Customize image, the quotation image studio's Clean up and Change it (2 credits each). 1 credit is about Rs 4 (costs in `src/lib/imageCredits/costs.ts`). It also records every press for the founders' tracking page.

**Measure first.** The migration ships with `enforce = false`: every press is recorded and NOBODY is refused except by the pause switch, so nobody loses access on the day it ships. The owner turns limits on after reading real numbers. With limits on, a press is refused (`PAUSED`, `NO_ALLOWANCE`, `USER_MONTH`, `USER_DAY`, `POOL`) when the person has no allowance, has used their monthly credits or the daily cap, or the team pool for the month is used up. Month and day are India time. Unused credits do not carry over.

**Tables** (RLS on, no policies, browser roles revoked; service role only): `image_credit_settings` (one row: `enabled`, `enforce`, `monthly_pool` 1500, `daily_cap` 60, `inr_per_usd` 88), `image_credit_allowances` (`user_id`, `monthly_credits`), `image_credit_ledger` (`user_id` nullable `on delete set null`, `tool`, `credits`, `usd_estimate`, `status` charged/refunded). **Functions** (SECURITY DEFINER, `search_path = public, pg_temp`, service role only): `image_credit_spend` (locks the settings row so two presses cannot both pass a limit), `image_credit_refund`, `image_credit_status`, `image_credit_report`.

**Code.** `src/lib/imageCredits/` (`costs`, `spend` with `NOT_BILLED`, `falBalance`, `report`, `note`, `caller`), `src/components/imageCredits/CreditNote.tsx` (the line beside the buttons; shows nothing while limits are off; credits only, never rupees or model names), routes `GET /api/image-credits/me` (any signed-in person), `GET /api/image-credits/report`, `POST /api/image-credits/settings`, `POST /api/image-credits/allowance` (administrators only, `creditCaller(req, true)`), page `/image-editor/usage` ("Picture credits", administrators only, in the module's own nav; its per-person table shows credits a month, used this month and left this month, `creditsLeft` in `report.ts`). The three paid routes call `spendCredits` once, after every free refusal and immediately before the paying call, and `spend.refundIfNotBilled(reason)` on failure.

**Rules.** The check fails CLOSED: if the wallet cannot be read, the press is refused (`UNAVAILABLE`). Credits are returned only for `NOT_BILLED` reasons (fal refused before running: not configured, bad key, no fal credit, unsupported image, moderation, busy); a timeout, a 5xx or an empty answer stays charged, the same "may already have been billed" rule as the no-retry rule. shortcut: assumes fal does not bill those refusals; trim the list if fal's own usage disagrees. `usd_estimate` is the price in `costs.ts` when the press was made; update it when the model changes, or the page drifts from fal's bill. "Pictures" on the page are charged presses; a retry or "Change this result" is another press. The fal balance is read from `GET https://api.fal.ai/v1/account/billing?expand=credits` (`credits.current_balance`, USD) with `FAL_BILLING_KEY`.

**Doors not covered.** The Anthropic "Understand" step in Customize image (billed by Anthropic, not fal) and `scripts/image-editor-smoke.mjs`. The per-minute limiter in each route stays: it is a burst guard, in memory per instance, not a spend cap.

**Rollout.** (1) Owner applied the migration with `supabase db query --linked --file` then `supabase migration repair --status applied 20270808000000 --linked`, NOT `db push` (nine older local-only migrations would have needed `--include-all`). The first version, `20270807000000`, collided with `quotation_payment_and_desk` already applied on the live database, so `migration list` showed it as applied while the tables did not exist: pick a version after reading the REMOTE history, and prove "applied" with a `to_regclass` probe. Nothing uses it until step 2. (2) Merge and deploy. (3) Create a fal BILLING-preset key and set `FAL_BILLING_KEY` in Vercel if the balance is wanted. (4) Watch the page for about two weeks. (5) Set allowances for the people who get credits (founders; the Star Seller; optionally a small baseline for everyone), then tick "Limits" (the page says whether they are ON or OFF; the box stays locked until someone has credits, since limits with an empty list would block everyone). Rollback: revert the PR; the tables are then unused (drop them in a later migration if wanted).

**Traps.** Turning limits on with no allowances blocks everyone: add allowances first. Sales staff without an allowance see "not switched on for your account". The day and month follow India time (the SQL uses `Asia/Kolkata`). Deleting a user keeps their ledger rows (shown as "Former member").

**Tests.** `supabase/tests/picture_wallet_pglite.mjs` (13 checks on the real migration: measure mode, pause, no allowance, monthly, daily, pool, refund, India month boundary, status, report, closed tables, bad cost, rerun), `src/lib/imageCredits/imageCredits.test.ts` (16: costs, the wallet's answers, refusal list, balance reader, the note, every paid route takes credits first), `src/app/api/image-editor/studio/routeBehaviour.test.ts` (the wallet in the real Studio route), the migration lists in `participantAndOrderTotalSecurity.test.ts`. Run the SQL suite: `node supabase/tests/picture_wallet_pglite.mjs <dir with @electric-sql/pglite installed>`.

## 14. Hotel Catalog, step 1: collections and the king bed (PR #1098, merged `1b1277d1` and live 2026-12-03 09:49 IST; migration `20270907000000` APPLIED 2026-12-03 09:34 IST, after a verified full backup and a rolled-back rehearsal)

**What it is.** A second screen inside the Image Editor ("Hotel Catalog" in its left menu) for making a hotel furniture catalog without anybody writing a prompt. A **collection** is one hotel room design. Step 1 builds its bed: staff add one to three photographs of the REAL bed, press "Make the bed picture", change the picture with one plain sentence at a time ("Change this", every version kept), and an approver **locks** the version the factory can build. The room set is built from the locked bed (step 2, section 15). Still to come: lifestyle rooms for Business hotels and Resorts (step 3) and the catalog output with 4K finals (step 4). Neither is built; each needs the owner's yes.

**Why it exists (owner, 2 Dec 2026).** Staff tried to make room sets by hand in Nano Banana and ChatGPT and the wood colour, texture and proportions drifted from picture to picture. Clients are 4 and 5 star hotels and resorts, so a catalog must look like one catalog.

**How it keeps pictures consistent (the method, proved with 9 paid pictures on 2 Dec 2026 before any code).**
1. *The real bed is the reference.* The photographs of the real bed are sent as images, so the wood and the design come from the factory, not from words.
2. *A size guide.* A grey block model drawn from the true inches (`src/lib/hotelCatalog/sizeGuide.ts`, SVG made into a PNG with sharp) is sent as the LAST image, so proportions are not guessed. It is drawn as a standing photographer sees the set (eye level, real perspective): drawn flat, the model answered with a picture that read as a 3D render. King set: mattress 72 x 78 x 10, base 76 x 82 x 12, headboard 44 high and either 120 wide (behind both bedside tables) or 76 wide (the person chooses), one 18 x 18 x 20 bedside table each side.
3. *Fixed words.* `bedPrompt` and `changePrompt` in `src/lib/hotelCatalog/catalog.ts` are the only words the model ever gets, with one fixed shot (off-white studio, light from the upper left, eye-level three-quarter view through a 50 mm lens, "a real photograph, not a 3D render", white linen with terracotta accents). A change adds only the person's one sentence.
4. *A person approves.* The model still moves small details (a brass line, a notch), so nothing is final until it is locked.

**Proof findings worth keeping (they decide how step 2 must work).** The same piece asked for twice drifts, so each piece must be approved ONCE on its own and that approved picture reused as the reference everywhere. A small camera change is ignored (a near copy comes back); a new view works only when the size guide is IMAGE 1 ("this is the composition") and the view is clearly different (a straight front view worked). 4K works (`resolution: '4K'` returns 4800 x 3584) and is kept for the catalog output step; step 1 works at 1K.

**The tool's own words, tested (3 Dec 2026, 7 paid pictures, about 15 seconds each).** Three different real beds from whole, uncropped factory photographs (wide upholstered headboard with wings; fabric panels between round posts on legs; a herringbone wooden headboard on tapered legs) each came back faithful to the photograph, the factory floor ignored. "Remove the brass lines" changed only that. Two things to know: (1) two changes in one sentence, only one was made ("remove the brass lines and make the base 4 inches taller" removed the lines and left the base), so the screen asks for ONE change at a time; (2) the headboard choice must match the real bed: a bed with side wings made with "same width as the bed" loses its wings. The eye-level perspective guide and the photograph wording were adopted the same day after a side-by-side on two beds.

**Owner decisions (3 Dec 2026).** Collections are shared with the WHOLE TEAM (everyone who can open the Image Editor sees every collection; Studio Image results stay private to their maker). A catalog picture takes 2 picture credits (wallet tool `hotel_catalog`).

**Pages.** `/image-editor/catalog` (every collection as a card with its cover; "New collection" for people with Use) and `/image-editor/catalog/[id]` (the picture, all versions, the three steps, Lock / Unlock). Both sit behind the module's `ModuleGuard` and use `useCatalogSession.ts` for the profile, the grants and the bearer-token fetch.

**Routes** (all under `/api/image-editor/catalog/collections`, service role, bearer token; `src/lib/hotelCatalog/server.ts` `authorizeCatalogCaller(req, need)`):

| Route | Needs | Does |
|---|---|---|
| `GET /` | view | every collection, newest first, with a signed cover link |
| `POST /` | create | start a collection (name, 1 to 80 characters) |
| `GET /[id]` | view | the collection and all its pictures with signed links (1 hour) |
| `PATCH /[id]` | approve | lock a generated bed picture of that collection, or `null` to unlock |
| `POST /[id]/references` | create | add one photograph (raw JPEG body, shrunk in the browser, up to 3, 4 MB) |
| `DELETE /[id]/references?picture=` | create | remove a photograph added by mistake |
| `POST /[id]/generate` | create | `{mode:'bed', headboard}` or `{mode:'change', pictureId, instruction}`: ONE paid request, 2 credits |

**Database** (migration `20270907000000_hotel_catalog_collections.sql`): `hotel_catalog_collections` (name, `locked_picture_id`, `locked_by`, `locked_at`) and `hotel_catalog_pictures` (`collection_id` on delete RESTRICT, `piece` (step 1 writes `bed_king` only; a shape check, so step 2 needs no migration for new pieces), `kind` reference / generated, `storage_path` `<collection_id>/<id>.jpg`, `parent_id`, `instruction`). Row level security ON with NO policies and browser roles revoked: only the routes read or write. Private bucket `hotel-catalog` (JPEG, 25 MB) with no storage policies. The existing action `approve` is attached to `image_editor` (denied by default, admin role seed only). `image_credit_ledger_tool_check` is widened by `'hotel_catalog'`. The migration proves all of this in a `do` block when it is applied.

**Permissions.** `view` opens and reads; `create` ("Use") makes collections, adds photographs, generates and changes; `approve` (shown in Control Center as "Lock catalog designs") locks and unlocks. `create` and `approve` are dormant without `view` (`deriveImageEditorCapabilities` gained `canApprove`; the routes check `view` first through `authorizeHistoryCaller`, which now also returns `isAdmin`). Granted per person in Control Center, never by role.

**Rules.**
- A locked bed refuses everything that would change it: generate, change, add or remove a photograph (409). Unlock first.
- Only a generated bed picture of the same collection can be locked or changed; the picture id comes from the browser and is tied to the collection inside the query.
- One press is one provider request, never retried (`callFal`); credits are taken just before it and given back only when the provider clearly refused (`spend.refundIfNotBilled`).
- A change sends the current picture as IMAGE 1 and the first photograph of the real bed as IMAGE 2 (true colour only).
- The screens say nothing about providers or money; the shared `CreditNote` shows credits only, and only when limits are on.
- Real product photographs never go into git (public repository). The proof material is on the owner's PC under `BOE-Development\temporary\hotel-catalog`.

**Traps.**
- The generate route reaches sharp, so it is named in `next.config.ts` `outputFileTracingIncludes` (guard: `src/lib/orders/sharpTracing.test.ts`). Any later catalog route that draws a guide needs the same line.
- `hotel_catalog_pictures.collection_id` is RESTRICT: removing a collection means objects first, then picture rows, then the collection. There is no "delete collection" yet.
- The list route reads the newest 100 collections and 2,000 pictures; add paging before a catalog outgrows that.
- The fixed words are tuned to Nano Banana 2 (`PI_IMAGE_EDIT_MODEL`). Changing that model changes this tool too: run a bed and a change before shipping.

**Tests.** `src/lib/hotelCatalog/hotelCatalog.test.ts` (16: the size guide, the fixed words, names and changes, each route's grant, locked-before-credits, ids tied to the collection, closed tables), `src/lib/permissions/imageEditor.test.ts` (`canApprove`, the Control Center label), `src/lib/imageCredits/imageCredits.test.ts` (the tool list against the newest ledger check, the generate route in the paid-door list), the migration lists in `participantAndOrderTotalSecurity.test.ts`.

**Live check (3 Dec 2026, signed in as the owner).** The whole chain ran on production once: create a collection, add and remove photographs, make the bed (18 s), "Change this" (15 s), lock, unlock; credits 300 to 296. The trial collection "Trial 1 - wing headboard bed (photo 33)" was left in place, unlocked. Loading: collections page about 1.9 s on a repeat open, list call 0.3 s, collection call 0.7 s, adding a photograph 1.2 to 1.6 s on the server; a picture is about 90 KB. The page starts its read without waiting for the profile, and the collection route reads side by side. A wait of 10 to 20 s before a request left the browser was seen four times on the owner's PC, each after the page sat idle on a connection that had died; the server was not the cause.

**Not built, on purpose.** Lifestyle rooms, 4K finals, spec sheets and PDF, deleting or renaming a collection, more than one view of the bed, an AI helper that rewrites the person's sentence. (The twin beds and the other room pieces are section 15.)

## 15. Hotel Catalog, step 2: the room pieces, made from the locked bed (PR #1102, merged `c7b962e5` and live 2026-12-03 11:39 IST; migration `20270908000000` APPLIED 2026-12-03 11:29 IST, after a verified full backup (295 tables, 480,464 rows, 0 errors) and a rolled-back rehearsal; recorded in the migration history)

**What it is.** The collection page gains a row of the 14 pieces of the room set: the king bed (section 14, unchanged) and 13 room pieces. Once the king bed is LOCKED, each room piece is made with one press ("Make the study table"), changed with one plain sentence at a time, and locked on its own by an approver. Every version is kept. Nobody writes a prompt.

**The pieces and their sizes** (`src/lib/hotelCatalog/pieces.ts`, width x depth x height in inches; the owner's list of 2 Dec 2026):

| Piece | Size | Notes |
|---|---|---|
| Twin beds | two 42 x 78 mattresses on 46 x 82 bases, one 18 x 18 x 20 bedside between | the person chooses one long headboard or one on each bed; the single mattress size is ASSUMED |
| Bedside table | 18 x 18 x 20 | copied part for part from the one beside the locked bed |
| Study table | 48 x 24 x 30 | one drawer, cable grommet |
| Study chair | seat height 18 | 18 x 20 x 33 overall is ASSUMED |
| Wardrobe | 36 x 22 x 72 | two doors, plinth |
| Lounge chair | seat height 17 | 28 x 30 x 30 overall is ASSUMED |
| Coffee table | 40 x 24 x 18 | |
| Round coffee table | 24 across x 18 | the guide shows a square block; the words say "circle" |
| Bench | 60 x 18 x 18 | upholstered seat |
| Luggage rack | 30 x 18 x 24 | slatted top 3 inches below the height, low back rail whose top is the height, shoe shelf |
| Pantry unit | mini fridge below, one drawer, marble top | 24 x 22 x 34 is ASSUMED (no fridge model given) |
| TV unit | 48 x 16 x 18 | on 6-inch legs, a 12-inch box: a door each end with its pull on the inner side edge, one open bay in the middle (no shelf) with a round cable hole in its back |
| Sofa | 60 long | 32 deep x 32 high, seat 17 is ASSUMED; a sofa-cum-bed looks the same closed |

**How a room piece is asked for.** Images, in order: the LOCKED bed picture, the first photograph of the real bed when there is one (true colour only), and the piece's own grey block size guide LAST. Words: one fixed studio shot for every single piece (`PIECE_SHOT`: chest height, 85 mm, "not a 3D render"), then `THE PIECE:` (how it is built, from the list; it never names a wood, a colour or a fabric), `DESIGN:` (copy the wood, the frame, the drawer pull and the upholstery from the locked bed) and `SIZE:`. The twin beds keep the king bed's shot and camera. A change sends the piece's current picture as IMAGE 1 and the locked bed as IMAGE 2 (colour only).

**The size guide's camera** is now a parameter (`sizeGuide.ts`). `BED_CAMERA` holds the tested king values (the king guide is unchanged); `pieceCamera` puts one camera angle on every single piece, three diagonals back, because closer than that a tall cabinet was drawn tapering.

**The fixed words, tested (3 Dec 2026, 20 paid pictures with the test script, about 14 seconds each; none from staff credits).** Round 1, one picture per piece: the wood, the finish and the shot were the same on all 13, which is the point. Four faults came from the first design words, and each has its own sentence now: a brass line on almost every piece ("No metal lines, no inlays"), an upholstered drawer front on the study table (upholstery ONLY on a seat, a back or cushions), a TV unit with rounded ends and knobs ("square corners", "no knobs"), and a pull drawn on the sofa's base. Round 2 (study table, TV unit, wardrobe, sofa, twin beds with a headboard each): all clean. Two things to know: (1) with the tightened words the bedside table came back on legs with a shelf, not as the cube beside the bed, so its words now describe the cube part for part; that last wording was NOT run in the test round (the approved 20 pictures were used) and was proved in the live check instead; (2) "Change this" with a very small change ("Make the legs thicker.") came back as a near copy, so that ready-made change was removed and the screen says to give a size or make a fresh picture.

**Locks.** The king bed's lock stays on `hotel_catalog_collections.locked_picture_id`. A room piece's lock is on its picture: `hotel_catalog_pictures.locked_at` / `locked_by`, one per collection and piece (unique partial index `hotel_catalog_pictures_one_locked_per_piece`; only a generated picture, by a check). Migration `20270908000000_hotel_catalog_piece_locks.sql`: two nullable columns, the check, the index, a `do` block that proves them; no row changes, access unchanged (row level security on, no policies).

**Routes** (changes to section 14's table).

| Route | Needs | Does |
|---|---|---|
| `GET /` | view | each card also carries `lockedPieces`; the cover and `pictureCount` are of the king bed only |
| `GET /[id]` | view | every picture also carries `piece` and `locked` |
| `PATCH /[id]` | approve | `{lockedPictureId}` locks that picture for ITS OWN piece; `{lockedPictureId: null, piece}` unlocks that piece (the king bed when none is named) |
| `POST /[id]/generate` | create | also `{mode:'piece', piece, headboard?}`; a change finds its piece from the picture it changes |

**Rules.**
- A room piece is refused until the king bed is locked (409), and refused once that piece has a locked version (409, unlock it first). Both before any credit is taken.
- The piece key comes from the browser and is looked up in the list (`ROOM_PIECES.find`, `pieceOf`); it is never used as typed.
- Locking a second version of a piece releases the first, then sets the new one; the index refuses two.
- The same 2 credits and the same one-request-never-retried rule as the bed.

**Known limits.**
- Unlocking the king bed does not unlock or remove the room pieces made from it. If the bed is then changed and locked again, the older pieces were made from the older bed: make them fresh.
- A room piece made while the bed is locked can still be changed after the bed is unlocked (a change needs only its own picture; without a locked bed it is sent without the colour image).
- The twin beds' guide and words were tested once each headboard; pieces were tested on ONE bed (photo 33, walnut with grey upholstery).

**Tests.** `hotelCatalog.test.ts` is now 24: the 8 new ones cover the piece list and its keys, every guide inside the picture, image numbering, the same shot and design words for every piece, the twin headboards, a change to a piece, room-piece refusals before credits, and the migration's index and check.

**Live check (3 Dec 2026, 11:40 IST, signed in as the owner).** On the trial collection: the bedside table tab refused to make anything until the bed was locked; the bed was locked (version 1); the bedside table came back in 15.7 s as the cube beside the bed (drawer with a recessed pull, open niche, the bed's wood, no brass line, no legs); it was locked and unlocked; the study table came back in 14.7 s (wooden drawer, recessed pull, cable grommet, no brass). The list card reads "Bed locked, 0 of 13 room pieces locked". Credits 296 to 292. The collection page read took 1.7 s on the first open after the deployment and 0.5 s after. The trial collection is left with its bed LOCKED and one unlocked version each of the bedside table and the study table.

**Not built, on purpose.** A second view of a piece, a different size per collection, a "make all pieces" button (each press is paid and each piece needs a person's eye), lifestyle rooms (step 3), 4K finals, spec sheets and PDF (step 4).

## 16. Hotel Catalog, step 3: the room pictures, built from the locked pieces (PR #1105; no database change)

**The room is fixed on the entrance side, 4 Dec 2026 (branch `feat/hotel-catalog-entrance-solid-tv-wall`, no database change):** on collection "Travis" the Entrance side drew a WINDOW on the TV wall with the study table and chair standing out in front of it. Owner: "we need to keep the window position, study table and chair position same as in main bed hero image. We cannot change the room setting in any way ... the study table position will be against wall. The same problem had come in last collection also." Causes: the camera words said the window showed "only its daylight at the right edge", and the study table stood "at the WINDOW END". Now the camera words say THE ROOM IS FIXED: the window end is behind the photographer and never appears; the TV wall is solid plaster along its whole length with no window, glass or curtains; the bed wall is solid too. The study table stands flat against the solid TV wall, the first piece from the window corner, in one line with the TV unit, never across the room or in front of a window. The study chair is pushed in facing the TV wall and is "exactly the chair of its own picture" (the old words described Trial 1's hand-hold-slot back, wrong for other collections). Entrance words only; the bed hero's words are unchanged.

**Entrance side in the hero's light, 4 Dec 2026 (branch `feat/hotel-catalog-entrance-golden-light`, no database change):** both Trial 1 room pictures were locked; the owner liked the light and mood of Bed (featured) and wanted the same on the Entrance side. Its light words asked for plain "bright soft daylight" and the picture looked flat. Now it has the hero's warm golden late-afternoon sunlight, coming from the window behind the photographer, with glowing lamps, soft shadows and the same "inviting, lived-in five-star mood". Words only: passing the hero picture in as a reference would copy its camera.

**Desk first from the window, 4 Dec 2026 (branch `feat/hotel-catalog-desk-first`, no database change):** on the next Trial 1 Entrance side the finish matched, but the TV unit stood nearest the window and the desk beyond it. Cause: the TV unit was placed "exactly opposite the foot of the bed", and in this view the bed is near the window end. Now the desk is the first piece on the TV WALL from the window, the TV unit stands just beyond it (opposite the bed), the order sentence reads from the window and names the luggage rack in front of the wardrobe, and the rack is asked to be clearly visible.

**Desk against the wall, 4 Dec 2026 (branch `feat/hotel-catalog-desk-on-wall`, no database change):** on the first real Entrance side (Trial 1) the study table stood out in the room. Cause: the camera words put the photographer "just behind the study chair" with the table and chair "large in the right foreground". Owner: keep his layout and never move furniture. The table now stands flat against the TV WALL in one line with the TV unit, the chair pushed in facing the wall, and the camera sees the TV wall at a steep angle with the table nearest at the right edge. Same change, owner: "the color of the entire furniture has to be match" (the Trial 1 desk and chair came out lighter, the chair in another fabric). The room words now make the bed the one master finish: every piece takes the wood of the bed and the upholstery of the bed headboard, even where its own reference picture looks lighter.

**Study chair back, 4 Dec 2026 (branch `feat/hotel-catalog-chair-wood-back`, no database change):** the owner sent a photo of the back he wants and chose "exactly like the photo": the back is a solid-wood frame (the side posts continue down into the back legs, and the top rail has a slim open hand-hold slot) around a flat upholstered panel set inside it, so from behind the wood frame shows all round the panel; no buttons, piping or stitching. In the study chair words (`pieces.ts`) and its room place (`rooms.ts`, seen from behind on the entrance side). Chair pictures made before keep their look; a new chair picture follows it. The photo is kept outside the repository (BOE-Development temporary folder).

**Changed again 4 Dec 2026 (branch `feat/hotel-catalog-universal-room`, no database change): one universal room.** Owner: "we'll be generating one image only. We'll not be generating different images for business hotels and resorts ... because creating different images for different categories is a difficult job, and putting it up in a catalog is even more difficult". The Business hotel and Resort looks are gone: `rooms.ts` has one look (`LOOK`) that suits a city hotel and a resort alike (a honed warm-beige stone floor with a large taupe rug, a full-height window with sheer curtains and green trees outside, recessed lights, no ceiling fan, a potted plant and one small abstract print), and two room pictures: `room_hero` "Bed (featured)", the PDF cover when locked, and `room_entrance` "Entrance side". Cameras, light and furniture places are unchanged. The four look keys (`room_resort_hero`, `room_resort_entrance`, `room_business_hero`, `room_business_entrance`) no longer show on the page or in the PDF; their rows, if any were made, are kept. The paragraph below describes the two looks as first built that day.

**Changed 4 Dec 2026 (branch `feat/hotel-catalog-bed-hero-rooms`, no database change): a bed hero and an entrance side.** The owner found the Resort TV wall "odd" and not natural (every piece in one row on one wall, seen straight on). The room was redesigned from 24 real 4-5 star rooms and proved on paid test pictures with the test script (owner's yes for each run; about Rs 105 in all, none from staff credits). Each look (Resort, Business hotel) now has two angles of ONE room, described once with named walls (BED WALL, TV WALL, ENTRANCE WALL, WINDOW END) and every left and right said from the camera: the **bed hero** ("bed (featured)": a close, low, three-quarter shot where the bed set fills about 60% of the picture, warm late-afternoon light) and the **entrance side** (the owner's own layout and view, from his two pictures: "dont change teh layout or position of furniture. This layouting is final". The photographer stands at the window end, just behind the study chair, and looks along the room to the entrance: the bed on the left; across the back the fluted-glass washroom, the pantry unit beside it and a short entry corridor with the wardrobe inside it on the TV wall side, the luggage rack in front of it and the door at its end; on the right the TV and TV unit, then the study table and chair in front. Before that, several cameras were tried and rejected, among them a corner view facing the TV wall that the owner rated a showroom line-up; turning the camera toward the wardrobe and desk fronts did not come out, and the owner settled on this view. The bed hero keeps its own proved entrance wall words, since the entrance is behind its camera). The owner chose two angles, not three; **Resort first**: the PDF cover is the first locked bed hero (Resort, then Business), else the first room picture. Owner: **start fresh**: the room keys are new (`room_resort_hero`, `room_resort_entrance`, `room_business_hero`, `room_business_entrance`), so the earlier bed wall and TV wall pictures (one Business TV wall was locked) no longer show on the page or in the PDF; their rows stay. The twin choice now applies to both angles. The ready-made change "Remove the bed at the bottom of the picture" is gone: the bed in a room is now the real locked bed. Learned on the test pictures: sent a finished room photo to furnish, the model kept that photo's own furniture, so our pieces are sent as pictures with no room photo; the entrance side names the TV wall's pieces nearest the camera first (`tvWallOrder`), because once the pantry and the study table came out swapped. The table below is updated; the rest of this section describes step 3 as first built.

**What it is.** The collection page gains a second row, "Room pictures", with four pictures: Business hotel and Resort, each as a bed wall and a TV wall. One press ("Make the room picture") places the LOCKED pieces of the collection in that room. A room picture has versions, "Change this" in one sentence and its own lock, like a room piece. Nobody writes a prompt.

**Why two views (owner, 3 Dec 2026: "Two views").** One picture cannot show 13 pieces. Between the two views every piece appears in a room (`PLACES` in `src/lib/hotelCatalog/rooms.ts`):

| View | Pieces, in the order their pictures are sent | Needs locked |
|---|---|---|
| Bed (featured) | the king bed set or the twin bed set (the person chooses; twin only when the twin beds are locked), bench, sofa, coffee table (only with the sofa), lounge chair, round coffee table (only with the lounge chair) | the king bed (and the twin beds for a twin room) |
| Entrance side | the same bed, TV unit, study table, study chair (only with the study table), pantry unit, wardrobe, luggage rack | the king bed (and the twin beds for a twin room) and the TV unit |

The bedside table is not sent on its own: it is part of the bed set's picture. A piece that is not locked is left out, and the screen says so beside its name before the press.

**How a room is asked for.** Images: the LOCKED picture of each piece placed, the bed first on a bed wall (at most 6; the model takes 14). Words (`roomPrompt`): the hotel ("a premium five-star business hotel" or "beach resort"), "exactly these N furniture pieces and NO other furniture", one line per image with the piece's true size from `pieces.ts` and where it stands, the room (`LOOKS`: walls, window, floor), the camera (`CAMERA`: eye level, 24 mm, the same for both looks) and restrained styling. Picture shape 3:2, 1K. A change sends only the room picture (`roomChangePrompt`).

**Where it is kept.** A room picture is a row in `hotel_catalog_pictures` with the room's key in `piece` (since the second change of 4 Dec 2026 `room_hero` and `room_entrance`; earlier that day `room_resort_hero`, `room_resort_entrance`, `room_business_hero`, `room_business_entrance`; before that `room_business_bed`, `room_business_tv`, `room_resort_bed`, `room_resort_tv`, whose rows are kept but no longer shown) and its lock on the row, exactly like a room piece. No new table, no new column: the step 2 index (one locked picture per collection and piece) already covers it. The list card's "N of 13 room pieces locked" counts furniture only.

**Routes** (changes to section 15's table).

| Route | Needs | Does |
|---|---|---|
| `PATCH /[id]` | approve | `{lockedPictureId: null, piece}` also takes a room key |
| `POST /[id]/generate` | create | also `{mode:'room', room, bed?}` (`bed` is `king` or `twin`); a change to a room picture is found from the picture it changes |

**Rules.**
- A room is refused in plain words, before any credit is taken (409): "Lock the king bed first", "Lock the twin beds first, or choose the king bed", "Lock the TV unit first"; and once that room has a locked version ("This room picture is locked").
- The room key comes from the browser and is looked up in the list (`roomOf`); a room key is never a piece key and the other way round (tested).
- The same 2 credits and the same one-request-never-retried rule as every catalog picture.

**The fixed words, tested (3 Dec 2026, 10 paid pictures with the test script, the owner's yes; the step 2 test pieces stood in for locked pieces; none from staff credits).** Round 1 (four rooms and a twin room): every piece was placed where the words put it and was recognisably the same product. Two faults, both on the TV wall: the foot of a bed of the model's own design in the foreground, and once a built-in cupboard beside our wardrobe. The camera words now say where the photographer stands and forbid a bed, bed linen, a bedside table and a built-in cupboard. Round 2: the Business TV wall came back clean; the Resort TV wall still showed a strip of white linen at the bottom, and "Remove the bed at the bottom of the picture." removed it and kept everything else, so that sentence is a ready-made change. A room with only the bed, the study table and its chair locked added no other furniture. "Remove the framed picture from the wall." changed only that.

**Known limits.**
- Small details drift in a room: the round coffee table's base and colour came back a little paler twice. A sentence ("no piece is lighter or paler than the others") was added after; it was not run again on the bed walls.
- A TV wall can still show a strip of bed linen at the bottom edge: use the ready-made change.
- A room picture is not remade when a piece in it is unlocked, changed and locked again: make the room fresh.
- Tested on ONE set of pieces (bed photo 33, walnut with grey upholstery) and at 1K only.

**Tests.** `hotelCatalog.test.ts` is now 31: the 7 new ones cover the four rooms and their keys, every piece appearing between the two views, only locked pieces and partners, the refusals in plain words, image numbering with sizes, the same furniture lines for both looks with the room change words, and the route refusals before credits with the list count.

**Live check (3 Dec 2026, 12:45 IST, signed in as the owner; PR #1105 merged `2d60e11c` 12:42 IST, live 12:44 IST).** On the trial collection: the TV wall refused with "Lock the TV unit first"; with the study table locked, the Business bed wall came back in 14.9 s with only the bed set and the study table; the room was locked (that request took 11.2 s once, probably a cold start) and unlocked (0.7 s); the study table was unlocked again. Credits 292 to 290. The trial collection keeps one unlocked Business bed wall picture.

**Not built, on purpose.** A third view or a bathroom, a choice of camera, a "make all four" button (each press is paid and needs a person's eye). 4K pictures and the catalog PDF: section 17.

## 17. Hotel Catalog, step 4: the 4K pictures and the catalog PDF (no database change)

**What it is.** Locking a piece or a room picture now also makes its **4K picture**, and the locked picture shows "Download 4K". A new card at the foot of the collection page, **Catalog PDF**, makes one PDF from the locked pictures to send to a hotel. Owner decisions (3 Dec 2026): enlarge the locked picture rather than make it again; sizes and materials on each piece's page, **no prices**; one PDF to send plus the 4K pictures downloaded on their own; paid tests yes; "you do it" for the release.

**The 4K picture** (`src/lib/hotelCatalog/finals.ts`). The locked picture itself is enlarged by SeedVR (`fal-ai/seedvr/upscale/image`, already used by Studio Image: `noise_scale` 0, factor to reach a 3840 long side, PNG back), then resized to the exact shape of the locked picture and saved as a JPEG (quality 92) at `<collection>/final/<picture id>.jpg` in the same private bucket. A picture has a 4K version when that file exists: no table changes. About $0.01 a picture, so **no picture credits** are taken. Made once: a picture that already has one is not sent again.
- It runs inside the lock request (`PATCH /[id]`, now `maxDuration` 60), AFTER the lock is saved. If it fails, the lock stands and the page says so; "Make the 4K picture" locks the same picture again, which makes only the missing 4K picture.
- Why resize after: SeedVR rounds its output to its own sizes (1200 x 896 at x3.2 came back 3840 x 2880, not 3840 x 2867). Stretching it back matched the original best of three ways tried, so proportions never change.
- Pictures locked before this change have no 4K picture until someone presses "Make the 4K picture".

**The catalog PDF** (`src/lib/hotelCatalog/catalogPdf.ts`, `POST /[id]/pdf`, needs "Use"). A4 landscape, drawn with PDFKit like the quotation PDF: a cover (the first locked room picture, or the bed, with the title and the logo), one page per locked room picture, one page per locked piece (the picture beside its rows), and a back page with BOE's address, phone, email and website. Piece rows (`specRows`): size W x D x H in inches and cm (from `pieces.ts`; the two bed sets give their mattress and bedside sizes instead), seat height where there is one, the pantry unit's details, "Solid wood and plywood with wood veneer", and the finish line typed on the card (left out when empty). Each picture's 4K version is used when it exists, else the locked picture.
- The person types the cover title (the collection's name by default, up to 80 characters) and one finish line (up to 160).
- Refused until the king bed is locked (409), before any picture is read. Pieces and rooms that are not locked are left out; the card lists them first.
- **Size:** the PDF is answered directly and not stored, so it must stay under Vercel's response limit (about 4.5 MB). `buildCatalogPdf` puts the pictures in at 1800 px (quality 82) and steps down (1500/76, 1200/70, 1000/64) only if the file would pass 4.2 MB. The full sample (4 rooms, 14 pieces) was 1.95 MB at the first step and took about a second.
- No provider call, no picture credits.

**Tested before shipping (3 Dec 2026, the owner's yes; about Rs 6).** Six pictures enlarged with the test script (four pieces, two rooms): 24-28 s each including the download of a 12-14 MB PNG, no failures; wood grain, fabric and edges sharper than plain resizing, design unchanged. A sample PDF was made by this code from the step 2 and 3 test pictures and sent to the owner.

**Routes** (changes to the tables above).

| Route | Needs | Does |
|---|---|---|
| `GET /[id]` | view | a locked picture also carries `finalUrl` (a one-hour download link named "<collection> - <piece> 4K.jpg") once its 4K picture exists |
| `PATCH /[id]` | approve | after a lock, makes that picture's 4K picture; answers `{ok, finalError}` |
| `POST /[id]/pdf` | create | `{title, finish}` → the PDF file |

**Known limits.**
- The 4K picture makes the lock take about 25-30 s instead of under a second.
- Unlocking a picture leaves its 4K file in the bucket (small; nothing shows it).
- (Resolved 3 Dec 2026: the owner confirmed every size; since section 18 each piece's page prints the sizes its picture was made at.)
- The 4K step was tested with the test script, not through the app, before the merge; the live check is the first run through the route.

**Tests.** `finalsAndPdf.test.ts` (6): the 4K size and factor, the download name, each piece's rows (no price anywhere), the PDF's page count and size limit, the lock route making the 4K picture only after saving with one paid call and no credits, the PDF route's grant and refusal order, and `next.config.ts` shipping sharp and the logo for both routes.

**Not built, on purpose.** A print PDF at 4K (the owner chose one PDF to send), prices, product codes, a ZIP of all 4K pictures, a PDF kept in storage.

## 18. Hotel Catalog: standard sizes (migration `20270909000000` APPLIED 2026-12-03 15:04 IST, after a verified full backup (295 tables, 480,651 rows, 0 errors) and a rolled-back rehearsal; recorded in the migration history)

**What it is.** A **Standard sizes** screen (`/image-editor/catalog/sizes`, linked from the catalog list and each collection) holds every number the pieces are made at, and every NEW picture follows it. Owner, 3 Dec 2026: "The sizes are right, keep them. But need an option to modify the standard size options, where all the new generations will follow the instructions from this section." His answers: approvers change them ("Lock catalog designs", admins always); old pictures are kept and marked; every number is editable; "you do it" with a paid test.

**The numbers** (`src/lib/hotelCatalog/sizes.ts`, client-safe). One group per piece, keyed by the piece key: king and single mattress (width, length), bedside table, and width x depth x height for every room piece, plus seat height for the study chair, lounge chair and sofa, and diameter + height for the round coffee table. `DEFAULT_SIZES` = the owner's sizes of 3 Dec 2026. Fixed on purpose: mattress thickness 10, base 4 inches larger than the mattress, headboard 44 high and 3 deep, part thicknesses (tops 1.5, legs 2, plinths), the TV unit's 14-inch doors. Rules (`sizesProblem`, checked on the screen and again by the route): every number 12 to 240 inches, whole or half inches, a seat at least 6 inches below the full height.

**How a picture follows them.** `pieces.ts` builds each block model and each piece's words from the sizes (`boxes(headboard, sizes)`, `words(headboard, sizes)`); `bedKingBoxes`, `bedCamera` and `bedPrompt` do the same for the king bed. Only the numbers inside the tested words change. **At `DEFAULT_SIZES` every block model, size guide, piece prompt, bed prompt and room prompt is byte-identical to before** (154 outputs compared against main when this was built; `sizes.test.ts` keeps the key block models literal).

**Each picture remembers its sizes.** `hotel_catalog_pictures.sizes` (jsonb, null = `DEFAULT_SIZES`, which is what every earlier picture was made at):
- a new bed or piece stores today's sizes; a "Change this" picture keeps its parent's; a room picture stores none (its pieces keep their own);
- a room picture describes each locked piece at the sizes ITS picture was made at, so the words match the pictures sent;
- the PDF page of a piece prints the sizes its locked picture was made at;
- the collection page marks a picture made at other sizes: "(old size)" on the piece's tab when its LOCKED version is old, and "Made at an old standard size. Make a fresh ... to follow today's sizes." under the picture. A piece is old only when its own group changed; the two bed sets also follow the bedside table (`groupsOf`). Nothing is unlocked or remade by itself.

**Database** (`20270909000000_hotel_catalog_sizes.sql`): table `hotel_catalog_sizes` (ONE row, `id boolean primary key default true check (id)`, `sizes jsonb` object, `updated_at`, `updated_by`), row level security on, no policies, revoked from browser roles; column `hotel_catalog_pictures.sizes jsonb` with an object check. No row changed or added: with no row saved, the owner's sizes are used.

**Routes.**

| Route | Needs | Does |
|---|---|---|
| `GET /api/image-editor/catalog/sizes` | view | today's sizes, when and by whom they were last changed |
| `PUT /api/image-editor/catalog/sizes` | approve | `{sizes}` → checked with `sizesProblem`, stored with unknown keys dropped (`completeSizes`) |
| `GET /collections/[id]` | view | also answers today's `sizes`; each picture carries `oldSize` |
| `POST /collections/[id]/generate` | create | reads today's sizes BEFORE any credit is taken; a failed read refuses (never falls back to the owner's sizes); stores the sizes on the new row |
| `POST /collections/[id]/pdf` | create | each piece's rows from its picture's own sizes |

**Tested before shipping (3 Dec 2026, the owner's yes; 4 pictures, about Rs 27).** With the app's own words and guides at changed sizes (study table 60 x 30 x 30, wardrobe 48 x 24 x 84, sofa 72 wide, bench 40 x 16 x 18), each picture came back in the new proportions: wider table, wider and taller wardrobe, longer sofa, shorter bench; same wood and design. The wardrobe came back with two finger-pull slots, one per door, instead of one shared pull (first read as bar pulls; a close-up showed recessed slots). Owner, 3 Dec 2026: every wardrobe gets ONE finger pull where the two doors meet; the wardrobe words now say so and forbid any other pull. Re-tested on 2 paid pictures (36 x 22 x 72 and 48 x 24 x 84, about Rs 14): both had one shared pull. Sheet: `proof/out/sizes-test-sheet.jpg` (not in git).

**Coffee tables and no invented drawers (3 Dec 2026, owner).** Both coffee tables came back as small dining tables (thin top, tall legs, an apron), the round one worst, and the study chair and luggage rack came back with a drawer or slot they do not have. Cause of the drawers: the shared design rule said to copy the bedside drawer and pull "on every drawer and door of this piece"; it now applies ONLY where THE PIECE names a drawer or a door, and says never to add a drawer, door, pull, slot or cut-out it does not name (study chair, lounge chair, bench and luggage rack also say so in their own words). New coffee table designs, chosen by the owner: rectangular = low, 25 mm (1 inch) top, four thick square legs flush with the corners, no apron, one open shelf 4 inches above the floor; round = 25 mm round top, four slim ROUND legs, one open ROUND shelf 4 inches above the floor, no apron. Both: no drawer, box, basket, cut-out, slot or pull; top and shelf plain and empty. The size guide can now draw a block as a cylinder (`Box` 7th value `true`), so the round table is drawn round. Tested on 7 paid pictures with the test script (about Rs 49, the owner's yes per run): 2-inch tops looked right; 25 mm tops then added a box on the shelf and a slot in the round top, which the "plain, flat and empty" words stopped; the last round (both tables and the study chair) was clean. The luggage rack was not re-tested. Pictures already made keep their look; "Make a fresh" uses the new words.

**Scrolling no longer changes a size (3 Dec 2026).** Saving the round coffee table at 30 across stored 17: the diameter box still had focus when the page scrolled to Save, and scrolling over a focused number box changes it. Each size box now lets go of focus on a scroll (`onWheel` blur), so the page scrolls and the number stays. The owner's sizes were re-saved and checked after a reload (round coffee table 30 x 18, owner's choice the same day).

**Light on the front, light and shade, tapered chair legs (3 Dec 2026, owner).** A chair turned away from the light came back with a dull front, and the pictures looked too bright and flat. The shared shot words for every room piece now turn the FRONT of the piece toward the light (seat and back of a chair or sofa, doors and drawers of a cabinet, top of a table), and the light is a directional key from the upper left with a gentle fill from the right: lit faces, soft shade on the faces turned away, true mid-tone exposure, not washed out. The study chair legs taper on the two inside faces from about 1.75 inches to about 1.1 inches at the floor, with a small chamfer at each foot, and the back legs lean back slightly (the owner found straight square legs too boxy). The king bed shot is unchanged. Tested on 4 paid pictures (about Rs 28, the owner's yes per run): the first pair faced the light but was too bright; the second pair had shade and tapered legs. Seen once: the lounge chair cushion showed a small zip, and once its grey read warmer (taupe); neither is forbidden yet.

**Pantry unit: door pull on its edge, 3-inch rim, side vents (3 Dec 2026, owner).** The lower part of the pantry unit is a hinged door, so its pull is one slim vertical finger recess on its right-hand opening edge near the top, not a cut-out centred in its top edge like the drawer above. A solid-wood upstand 3 inches high and about 3/4 inch thick runs along the back and both sides of the top, flush with the cabinet, front open, so items on the marble are held. Low on each side panel, where the fridge sits, three slim horizontal vent slots with rounded ends (about 8 x 3/8 inch, 1 inch apart) let warm air out and read as one calm design detail. The typed height is the overall height (the PDF and the room pictures print it), so the marble sits 3 inches lower: 31 inches at the standard 34. To keep the marble at 34, type 37 on Standard sizes. All three changes were first made on the live Trial 1 pantry with "Change this" (6 credits).

**TV unit: low box on legs, side-edge door pulls (3 Dec 2026, owner).** On a closed plinth the TV unit read as a sideboard. The owner's standard for all TV units is now 6-inch legs and a 12-inch storage box, 18 inches overall (48 x 16 x 18, saved on Standard sizes and the code default). The box (overall height less 6) stands on four straight square solid-wood legs about 6 inches high and 1.75 inches thick at the corners, open underneath. The doors sit at both ends, so each door's pull is one slim vertical finger recess on its inner side edge next to the open middle, nothing on its top edge. On the live Trial 1 TV unit, "Change this" put it on legs and moved the grooves (4 credits), but an edit kept the old proportions: a big proportion change needs a fresh picture from the new size guide. That first picture also grew a deep base rail, so the legs read as a third of the box: the words now lead with the proportions (legs exactly 6, half the 12 inch box), forbid any apron, rail, stretcher or base frame, and drop the middle shelf, because a 12 inch box is about 10.5 inside and a shelf would leave two 5 inch slots. The size guide was drawn and measured before any paid picture: the leg is about half the box. Of 2 paid tests one was right and one put the legs in a second frame of rails under the box, so, on the owner's word, the words now say there is only ONE frame, the box, with the bare legs meeting its underside. The open bay's back panel has one round cable hole about 2 inches across, centred.

**Luggage rack: low back rail inside the height (3 Dec 2026, owner).** The Trial 1 luggage rack came back with its back rail on posts about 7 inches above the slats, so it looked about 30 inches high while the catalog prints 24; a "Change this" asking for 3 inches did not lower it, because an edit keeps the picture's proportions. The typed height is now the top of the rail. Two paid tests asking for a rail 3 inches above the slats still drew it about 6 inches up; the owner chose one of them. Asking for 6 inches instead (#1118) drew the rail about 10 inches up with the slats overhanging the frame, so the words went back to those that made his pick: the slats 3 inches below the typed height (21 of 24), the two back legs carrying on up only 3 inches to one slim rail, open between rail and slats, no back board. The model draws this rail about twice as high as asked, so the picture reads a little taller than the printed size; the owner accepted that when he chose the picture. The size guide draws it that way (back legs first, rail posts after the slats, front legs last, so the blocks overlap correctly). Pictures already made keep their look; "Make a fresh luggage rack" uses the new words.

**Known limits.**
- A picture can only show proportions, not true inches; a changed size shows as a changed shape.
- Changing the bedside size marks both bed sets and the bedside table old; the locked king bed still carries the old bedside tables until it is made again.
- One set of sizes for the whole company, not per collection or per hotel.

**Live check (3 Dec 2026, signed in as the owner, after PR #1109 went live at 15:17 IST).** The screen loaded the owner's sizes; study table width 48 changed to 49 and saved ("Last changed ... by Nishant Soni"); the trial collection's study table then read "49 x 24 x 30" and its picture showed the old-size note; the original sizes were filled back in and saved (all 42 numbers checked). The note read "study tableto follow" (a text run with an entity lost its space); fixed by making it one string. No picture was made in the live check.

**Tests.** `sizes.test.ts` (12): the defaults and the tested block models, every block model equal to the typed size at two size sets, the words changing only in their numbers, room and PDF lines from each picture's own sizes, the refusals, the old-size rule, the route grants and order, and the migration's shape. `hotelCatalog.test.ts` and `finalsAndPdf.test.ts` pass the sizes explicitly.

## 19. Hotel Catalog: a full-screen wait during every action (branch `feat/catalog-wait-screen`, 2026-12-04, no database change)

**Why.** Owner, 4 Dec 2026: while a picture or a 4K picture was being made the whole page stayed open, only the pressed button changed its words, so a person could think the page had hung and keep pressing.

**What.** While any action runs on the collection page (`busy` is set: photo, make, change, lock, unlock, pdf) the page renders `LoadingScreen`, the BOE One loader (dossier 08): fixed over the whole screen above everything, the logo animation, a line saying what is happening (`WAIT` in `src/app/image-editor/catalog/[id]/page.tsx`), and under it the changing one-liners from `src/lib/dailySplash`. It leaves when the action ends or fails; an error then shows on the page as before.
- The loader takes the clicks from its first frame but stays invisible for 0.8 s (its own CSS delay), so a quick action (unlock, a photograph) never flashes it.
- No new component and no new CSS. The buttons were already switched off during an action; that is unchanged.

**Known limits.**
- The picture is hidden during the wait (the loader is solid). The owner was offered a see-through version and chose this one.
- No Cancel: a request that has started cannot be stopped.
- A person using the keyboard can still type in the "Change this" box behind the loader (focus is not moved).

**Tests.** `hotelCatalog.test.ts`: the page renders the loader while busy and every kind of action has its own line (source text). **Not checked:** not seen in a browser before the merge; a real wait needs a signed-in action on the live collection.

## 20. Hotel Catalog: a design theme per collection (branch `feat/hotel-catalog-design-theme`, 2026-12-04; migration `20270911000000` APPLIED 2026-12-04 14:40 IST, after a verified full backup (299 tables, 481,181 rows, 0 errors) and a rolled-back rehearsal; recorded in the migration history)

**Why.** Owner, 4 Dec 2026, on Trial 2: the new collection's bedside table came back the same as Trial 1's. "New collection means new product range has to be made with respect to new bed design ... should not be same for all collections." For an upholstered bed: wood, a marble top or something else that matches the bed. Cause: `bedPrompt` always drew plain cube bedside tables and `DESIGN` in `pieces.ts` fixed plain square wood pieces; only the wood colour and fabric changed. Owner chose "AI writes it".

**What.**
- `hotel_catalog_collections.design_theme` (text, 1 to 1500 characters, null = no theme). Same closed access as the rest of the catalog.
- "Design theme of this collection" card on the bed tab (step 2, before "Make the bed picture") and on every piece tab: **Write it from the photos** sends the photographs of the real bed to Claude (`POST .../collections/[id]/theme`, `claude-opus-5-5`, then `claude-sonnet-5-5` on a 404), which writes 70 to 130 words: the bed's signature details to echo in wood or stone, the main wood, one or two second materials, legs or base, edges, pulls; never upholstery on case furniture. It is saved and shown in an editable box; **Save the theme** saves typed words (`PUT`, empty clears it). Needs Use. One Anthropic API request (`ANTHROPIC_API_KEY`), no picture credits. Words: `src/lib/hotelCatalog/theme.ts`.
- With a theme, `bedPrompt` asks for bedside tables "designed from the COLLECTION THEME ... not a plain cube" (one drawer at the top, an open niche or shelf below, never upholstered) and adds the theme; the bed itself is still copied from the photographs. `piecePrompt` swaps `DESIGN` for `THEMED_DESIGN`: wood and upholstery from IMAGE 1, everything else from the theme; every count, size, opening, part and named material (the pantry's marble top) of the piece's tuned words stays, but a named style of leg, frame or edge yields to the theme. The bedside table copies the one beside the bed in IMAGE 1, without the cube words.
- **Without a theme every word is exactly the tested one** (Trial 1 and every collection before 4 Dec 2026 are unchanged). A theme changes only pictures made after it; locked pictures stay.

**Order of release.** `COLLECTION_COLUMNS` now reads `design_theme`, so the migration had to be applied BEFORE the merge, or every catalog page would fail to load. It was.

**Known limits.** The theme is written from one bed and does not know other collections' themes, so two similar beds can get similar ranges. The piece words still name some styles (straight square legs, an exposed frame); the THEME-decides rule is a sentence, not tested on paid pictures yet. If the Anthropic credit runs out, the card says so and the theme can be typed.

**Tests.** `hotelCatalog.test.ts`: the bedside words with and without a theme, every piece keeps its tuned words and takes the theme, the theme check and tidy, the route takes no picture credits and reads only this collection's photographs, the migration's column and check. `sizes.test.ts` and both migration ledgers updated. **Not checked:** not seen in a browser; no theme written by the real API yet; no paid picture made with a theme yet.

## 21. Hotel Catalog: a range brief and a design library (branch `feat/hotel-catalog-range-brief`, 2026-12-04; migration `20270912000000` APPLIED 2026-12-04 18:55 IST, after a verified full backup (299 tables, 481,399 rows, 0 errors) and a rolled-back rehearsal; recorded in the migration history)

**Why.** Owner, 4 Dec 2026, on Trial 2: the study chair came back almost the same as Trial 1's. "For each collection, we need to have different designs ... each collection product range should not carry forward more than 20% of the design elements." With an upholstered bed the chair could be fully upholstered. Seating (chairs, sofa) must vary a lot; the other pieces less. Cause: the seating pieces' tuned words in `pieces.ts` describe a whole design (the study chair: wooden frame, tapered legs, a framed back panel with a hand-hold slot), and `THEMED_DESIGN` keeps every part the words name, so the theme could not change them. He then shared trend pictures: 20 study chairs, 20 lounge chairs, 18 sofas, no benches.

**What.**
- **Design library** (`src/lib/hotelCatalog/library.ts`): our own words for the families of each seating piece, drawn from his pictures. Study chair A to N (14; I to N added 4 Dec evening from his second set of 20 pictures), lounge chair L1 to L10 (10), sofa S1 to S8 (8), bench B1 to B6 (6, general bed-end bench types: he sent no bench pictures). Families that need metal work are marked. **The pictures are not in the repository** (it is public, and many are other brands' products): they are kept in `BOE-Development\temporary\hotel-catalog\design-library\`. `DEFAULT_FAMILY` names what the plain tuned words build (E, L1, S1, B1): every collection without a brief, Trial 1 included, counts as having used them. `DEFAULT_RANGE` describes the plain range element by element.
- **Range brief** instead of a one-paragraph theme, still in `hotel_catalog_collections.design_theme`: plain lines `LOOK: ...`, then one line per piece with the page's label (`Bedside table: ...`, `Study chair [C]: ...`, ... `Sofa [S3]: ...`), then `SHARED: ...` (what the range shares with the other collections and what is new). Each seating line names its family in [ ], or [NEW] for a seat designed from scratch (`NEW_DESIGN`). **Owner, 4 Dec: the families are references to think beyond the standard designs, not a closed list**; a seat may be a reference as it is, an adaptation, or a new design. Read by `briefLook`, `briefLine`, `briefCode`.
- **The writer** (`POST .../collections/[id]/theme`, `briefInstruction` in `theme.ts`) is sent the bed photographs, **every other collection's brief** (newest first, up to 12; a collection without one is described by `DEFAULT_RANGE`), and, per seating piece, **only the families no other collection took** (`familiesFree`; once all are taken, all are offered again and the writer changes the oldest more). It is told the 20% rule over ten elements (form language, wood and finish, second material, leg or base, seat form, back form, upholstery and stitching, edges, pulls, signature motif), that seating does NOT follow the bed's design (owner, 4 Dec, on a winged channel study chair: "Out of proportions. Too bulky"): each seat is first a well-proportioned piece of its own type, takes the bed's wood and fabric and at most ONE small bed element, and never the headboard's channels, wings or shell; SEATED_DESIGN puts PROPORTION FIRST (light, balanced, lines aligned) and the study chair's must words give slim proportions (seat 2.5 to 3 in, back and sides about 2 in, legs about 1.25 in, back no wider than the seat), that the families are references only (use, adapt, or design NEW; a reference another collection used may only be the start of a NEW design), that the study chair has no arms or arms no higher than about 25 in, and that tables and cabinets change only their style, never their parts. **The answer is checked before it is saved** (`briefProblems`): a missing line, a seating line without a family, or a family another collection took is refused with a 502 and nothing is saved. Up to 16,000 tokens and 170 seconds (`maxDuration` 180). Still no picture credits.
- **Prompts.** With a brief line, a seating piece's THE PIECE is its new `must` words only (size, seat height, arms or none, no drawer, no pull) and its DESIGN is `SEATED_DESIGN`: wood and upholstery from IMAGE 1, the whole design from THIS PIECE'S DESIGN, wood details from the COLLECTION LOOK. Every other piece keeps its tuned words and gets `THEMED_DESIGN` with the look plus `THIS PIECE: <its line>`. The bed picture gets the look plus the bedside table's line. **A plain theme of before (no `LOOK:` line) gives exactly the words of section 20, and no theme gives the tested words** (tests hold both).
- **Page**: the card is now "Design brief of this collection" (14 rows, lines kept when read-only), "Save the brief", and a wait line of "a minute or two". `cleanBrief` tidies a written or typed brief line by line within 5000 characters.
- **Migration `20270912000000`**: the `design_theme` check widens from 1 to 1500 to 1 to 6000 characters (drop and re-add the same-named check). No row changes, access unchanged. Rehearsed on the linked database in a rolled-back transaction: 6000 accepted, 6001 refused, live check still 1500 afterwards, no row changed.

**Order of release.** Reading needs nothing new. Saving a brief over 1500 characters fails until the migration is applied (the save returns "could not be saved"), so it was applied before the merge.

**Known limits.** The 20% rule over the ten elements is asked of the writer, and its SHARED line says what it shares; only the family rule is checked by code, and a [NEW] seat is always accepted: whether it repeats an earlier new design is left to the writer, who is shown every other brief. A person can type any family code by hand; the check runs only on written answers. The study chair may have arms only if their tops are no higher than about 25 in (64 cm), so they slide under the desk top; its standard width (18 in) is narrow for an armchair. Not tried on paid pictures yet.

**Study chair family O, 4 Dec 2026 (branch `feat/hotel-catalog-chair-family-o`, no database change).** A third set of 20 study chair pictures: 18 fit families A to N; two show legs that lean in like an A and meet under the arm with an arched opening below, now family O (arched A-frame sides). Family F also allows a woven cane back panel.

**Tests.** `hotelCatalog.test.ts`: reading a brief and a plain theme, the library (families, defaults, taken families not offered, all offered once taken), the answer check, seating prompts with must-have words only and no tuned design, the other pieces keeping their parts, the bedside line in the bed prompt, a plain theme keeping the words of section 20, the writer's instruction (other collections, free families only, metal flagged, the 20% rule), the route checking before saving and never reading itself as another collection, the new migration. Both migration ledgers list `20270912000000`. **Not checked:** not seen in a browser; the new writer has not called the real API; no paid picture from a brief yet.

**Bedside families, 4 Dec 2026 (branch `feat/hotel-catalog-bedside-families`, no database change).** The owner shared about 70 bedside pictures "of what are the possibilities". The bedside table now takes a family the same way the seats do: its brief line is "Bedside table [code or NEW]: ...", a family another collection took is not offered again, and `briefProblems` refuses a line without a code. The 24 families (`N1` to `N24` in `library.ts`, our own words; the pictures stay outside the repository) run from the plain cube of before (`N1`, the default for every collection made earlier) through sled sides, soft-radius cases, reeded fronts in a rounded wrap frame, drums, post-and-tray frames, woven shelves and fronts, turned and sabre legs and classic framed cases, to two wall-hung families. Owner's choices: a bedside has **one drawer over an open niche or shelf, or two drawers**; and **wall-hung is allowed**. The bed picture (`bedPrompt`) hangs the bedside tables on the wall with open floor under them only when the bedside line says "hangs on the wall"; every other one still stands on the floor with the same words as before. The twin set's bedside is "standing or hung exactly as in IMAGE 1". The writer is told the bedside is the one table that takes a family; it left the fixed-parts list of the other tables. Known limit: the grey size guide still draws a floor-standing bedside box (a comment in `catalog.ts` marks it). A brief written before this change has no bedside code: it counts as the plain cube's family (N1); only a brief the AI writes is checked, a hand edit is saved as typed.

**Coffee table and TV unit families, 5 Dec 2026 (branch `feat/hotel-catalog-tv-coffee-families`, no database change).** The owner shared 16 TV unit and 24 coffee table pictures. Both coffee tables and the TV unit now take a family the way the seats and the bedside do ("Coffee table [code or NEW]: ...", "Round coffee table [...]", "TV unit [...]"); `briefProblems` refuses their lines without a code, and a taken family is not offered again. Coffee tables (`T1` to `T11`, one list for both, each table taken on its own): four legs and a lower shelf (`T1`, the default), open frame, three splayed legs, tray top, two panel legs, corner block legs, crossed trapezoid base, posts on a floor ring, drum pedestal, curved segments, free-form top. TV unit (`V1` to `V8`): low box on corner legs (`V1`, the default), case on a base frame, splayed legs, rounded fluted ends, three wall-hung families, wrap band. With a line, the piece's prompt gives only its must-haves (`must` in `pieces.ts`) and `CASE_DESIGN` builds the rest from the line: never upholstered, light and slim with any heavy base set well in. Coffee tables: a thin top in wood or stone (owner, 5 Dec: "Yes we can have stone tops on coffee tables", which changes his 4 Dec rule of stone only on the bedside and the pantry), no drawer. TV unit: no stone; the door at each end with the side-edge pull and the one open bay with a cable hole stay; it hangs on the wall only when its line says "hangs on the wall". Owner's choices kept as notes only, not families: nested pairs of coffee tables, all-metal brass drums, a TV unit that runs into the desk (the room is fixed), the panelled TV walls, a slab TV bench without storage. Known limits: the grey size guide still draws the standard legs (a comment marks it), and the room picture's placement words still say the TV unit "stands" against the TV wall, so check the first wall-hung TV unit in a room picture. Without a line, the tested words of section 20 stay.

**Families on every room piece, built by hand and with basic machines, 5 Dec 2026 (branch `feat/hotel-catalog-craft-families`, no database change).** Overnight brief from the owner: look on Pinterest at the pieces he had not shared yet, keep only designs the factory can make by hand and with basic machines (no CNC, no bending press, no moulded foam), and make the picture words follow that. About 57 options were looked at and written up in our own words; the pins are listed outside the repository. Every room piece except the bed now takes a family (`FAMILY_PIECES`; the tables and cabinets are `TABLE_FAMILY_PIECES`): study table `D1` to `D10` (four legs and an apron drawer `D1` is the default; `D7` hangs on the wall), wardrobe `W1` to `W11` (flat doors on a plinth `W1`), luggage rack `R1` to `R8` (slats on four legs `R1`), pantry unit `P1` to `P7` (plain carcass on a plinth `P1`), and five more bench families `B7` to `B11`. A family the factory cannot build is kept with `hard: true` and never offered to the writer (`familiesFree` drops it): `D`, `N`, `L8`, `N8`, `N9`, `N19`, `N24`, `V6`, `T10`. Some others were reworded so their curves are cut from flat boards or solid wood in segments, or clad in flutes over a simple former (`F`, `L3`, `T4`, `T9`, `V4`). Two new rules in `library.ts`: `CRAFT` (what the factory has and what it never makes, such as bent doors, steam-bent frames, sculpted forms and moulded shells) goes to the writer and into every designed picture (seats, cases, and the bedside in the bed picture); `BUDGET` (at most one second material per piece, veneered ply panels, solid wood for legs and edges, standard hardware, never chunky) goes to the writer. `CASE_DESIGN` now opens with "PROPORTION FIRST". The study table, wardrobe, luggage rack and pantry unit gained `must` words that keep their factory parts: the desk's one drawer, grommet and open knee space (hung only when its line says "hangs on the wall"); the wardrobe's two full-height doors; the rack's owner-approved low rail 3 inches above the top and its shoe shelf; the pantry's drawer over the fridge door, stone top with the 3-inch wood upstand and the side vent slots. Known limits: the grey size guide still draws a wall-hung desk on legs (a comment marks it). A brief written before this change has no codes on these lines and counts as the default family. Without a line, the tested words of before stay.

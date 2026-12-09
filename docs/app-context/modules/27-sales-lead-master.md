# 27. Sales — Lead Master

**Update 2026-12-07 (Add lead with files, migration `20270923000000`):** Add lead is two columns and takes the enquiry's photos and files. Section 13.

**Update 2026-12-07 (repeat enquiry with files, migration `20270924000000`):** the queued files also go with "record a repeat enquiry". Section 14.

**Update 2026-12-07 (files in the Lead Master drawer, no SQL):** the drawer lists the lead's photos and files. Section 15.

**Update 2026-11-03:** the Lead Board (module 28, `20270525000000`) changes three things here. `view` no longer reads every lead: a person sees their own, and `view_all`, `assign` and Admin see all. The duplicate warning links to the lead and can record a repeat enquiry, which replaces rule 8. `/sales` opens My day. The rest of this file describes the Lead Master as built.

**Update 2026-11-06 (date filter and a compact "Allotted to", migration `20270606000000`):** the list can be cut to a day or a range of days, and the row of one chip per salesperson is now Everyone, Not allotted and ONE Person button. Rules 12 and 13 below; section 7 lists the new files. Everything else in this file is as built.

Written 2026-11-02 from the build, merged as PR #593 (dfe7a3c3). Migration `20270524000000_sales_lead_master.sql` is applied. Sales is module 24's second filled slot (Marketing was the first, module 26).

## 1. Purpose & users

- The owner asked on 2026-11-02 for a **Lead Master**: one place that stores every lead and records to whom each has been allotted, replacing the Google Sheet "Leads Master - 2026" (tabs 2026 / 2025 / 2024, plus Export, Campaign, Retailers, Architects, Worker, Job and a Variables tab of dropdown lists). A later **Lead Management** module will follow leads up; it does not exist, so the link from a duplicate warning to a lead is drawn but dead.
- Admin holds the module. Anybody else is Off until granted per person in Control Center → Access (group Sales): Viewer reads every lead (`view`); Contributor also adds a lead (`create`) and corrects its details (`edit`); `assign` (allot a lead, change who holds it) is a protected action, so it is granted per person and never by a level.
- Staff use phones: every screen was drawn and checked at 390 px.

## 2. Status

- Built and checked: `tsc`, lint, the new tests (logic, API wrappers, migration and parity pins, component renders), the whole suite, and an in-memory Postgres run of the real migration (46 checks, `supabase/tests/sales_lead_master_pglite.mjs`).
- **Not seen signed in, and the migration is not applied.** The screens were approved from a mock-up (rendered in headless Edge); the built screens were not opened in a browser by the builder.
- The register starts **empty**. Importing the 2024–2026 sheet is a separate, later step (section 11).

## 3. Pages and routes

| Route | Screen | Who |
|---|---|---|
| `/sales` | redirects to `/sales/lead-master` | module users |
| `/sales/lead-master` | `LeadMasterScreen`: five period cards (Today, Yesterday, Last 7 days, Last 30 days, All time), search, source filter, the "Custom dates" button, the "Allotted to" row (Everyone, Not allotted, one Person button), the table (cards on a phone), the lead panel, the confirmation | `view` (reads); `assign` shows the name dropdowns; `create` shows Add lead |
| `/sales/lead-master/new` | `AddLeadScreen`: number, source, optional details | `create` (anyone else sees why they cannot) |

Shell `src/components/layout/SalesLayout.tsx` (one nav item, Lead Master, lit on Add lead too); guard `src/app/sales/layout.tsx` (`ModuleGuard`, refused goes to `/modules`). List state (period, from, to, holder, source, search) lives in the URL (`useListUrlState`; `?from=2026-11-01&to=2026-11-05` are real dates, anything else reads as no filter).

## 4. Database (`20270524000000_sales_lead_master.sql`)

- `sales_leads`: `lead_no` (identity, never reused or edited), `received_on` (India date, a column default, immutable by trigger), `phone_e164` (CHECK `^\+[1-9][0-9]{7,14}$`, **unique index `sales_leads_phone_key`**), `source` (CHECK of ten keys), optional `name` / `email` / `location` / `requirement` (limits 120 / 120 / 120 / 4000), `assigned_to` (null = **not allotted**; `on delete set null`), `assigned_at`, `assigned_by`, `created_by`, timestamps.
- `sales_lead_events`: append-only (trigger), kinds `added` / `allotted` / `reassigned` / `edited`; the people columns are **plain ids with no foreign key** (a foreign key's `on delete set null` is an UPDATE the append-only trigger would refuse, so removing a person would be blocked by their own history). `edited` records which fields changed, never their values.
- Both tables: RLS on, `select` only to `authenticated` through a policy `module_entry_open('sales')`, no write grant, all writes through functions. Nothing is seeded.
- Functions (all `SECURITY DEFINER`, `search_path = public, pg_temp`): browser-callable `sales_lead_phone_check`, `sales_leads_page`, `get_sales_lead`, `create_sales_lead`, `update_sales_lead`, `allot_sales_lead`; internal (closed to browsers) `sales_leads_require(action)` (module gate, then the right: Admin or `resolve_permission`) and `sales_lead_json`. Errors are `SALES_FORBIDDEN` (42501), `SALES_NOT_FOUND`, `SALES_INVALID: …`, `SALES_CHANGED: …`.
- **`sales_leads_page` since `20270606000000`** takes eight arguments: the six above plus `p_from date` and `p_to date` (both default null). A given bound wins over `p_period`; one bound alone is open-ended; a pair the wrong way round is read as the range between. `periods` carries `yesterday` as well as today / week / month / all; the holder counts follow the chosen days. The six-argument function was dropped in that file (two would be ambiguous). A call with only the first six arguments, which is what the screen sends when no days are chosen, still resolves.
- Reused, not rebuilt: `normalize_lead_phone()` (20270305000000, the Exhibition Leads rule) and `is_eligible_order_assignee()` / `list_eligible_order_assignees()` (20260697000000: active AND (team = 'sales' OR the `can_be_order_assignee` grant)).
- The migration registers `create`, `edit`, `assign` on `sales` (Admin role rows, none default-on), changes the description in `app_modules` and `permission_modules`, and self-checks (four Admin rows, nothing default-on, RLS on, no browser write grant, `anon` cannot execute anything, the internal gate is closed).

## 5. Permissions & access

- Module key `sales`; actions `view`, `create`, `edit`, `assign`. Mirrors `registerModule('sales')` in `src/lib/permissions/modules.ts`; levels Viewer / Contributor in `accessCatalog.ts`; `assign` is in `PROTECTED_ACTIONS`; `enforcement.ts` says `enforced`.
- The screens read the signed-in person's rights through `useSalesAccess()` (permission context; nothing is offered while an administrator previews somebody else). The database decides every write.
- Without `assign` the holder is shown as text, never a dropdown.

## 6. Business rules (owner decisions, 2026-11-02)

1. The contact number is stored in **one format** (`+<country><digits>`; display `+91 98765 43210`) and is **unique** across the whole register, all years. A duplicate saves nothing and shows the existing lead: its number, the day it was received, its source, and who holds it (or "Not allotted yet"). The "Open lead" link is drawn and does not work until Lead Management exists.
2. The **received date** is today in India, filled in by the database, shown locked, never edited.
3. **Adding a lead does not allot it.** A new lead is "Not allotted". Allotting happens afterwards from the list. **Since 20270728000000 (module 28 rule 44, owner 2026-11-16) a salesperson who adds a lead keeps it: it is theirs at once, with a first call today. A Manager, a Lead manager and an Admin keep what they add only when ticked "Can be given leads"; otherwise the lead is Not allotted, as described here.**
4. **Allotting**: a dropdown of sales candidates on each row (and in the lead panel). Picking a name for a lead nobody holds saves **at once**. **Changing** a name asks "Change who holds this lead?" (From → To, "Keep as it is" focused). The owner decided the first allotment does not ask. The database refuses a change whose "who I saw holding it" is stale (`SALES_CHANGED`), so a screen that was out of date can never reassign a lead silently.
5. Only a person who is active and counts as a sales candidate can be chosen. Allotting and changing both need `assign`. **Since 20270527000000 the candidates are everybody with a Sales job in Control Center** (`sales_lead_can_hold`, `list_sales_lead_holders`, module 28 section 5), no longer the Orders rule below. Old leads from the Google Sheets (20270530000000, module 28 rule 26) carry an "Old lead" tag and stay out of the Not allotted list.
6. Only the number and the source are required; name, email, location and requirement are optional (many leads arrive with only a number).
7. Ten sources: Website, WhatsApp, Instagram, Insta Promo, Facebook Promo, Google Ads, Campaign, Reference, Repeat Customer, Others. "Campaign" is in use in the sheet but missing from its Variables list.
8. A repeat enquiry from a known number cannot be recorded yet: it is blocked with the holder shown, until Lead Management can hold follow-ups.
9. Out of the register by decision: the sheet's **Worker** and **Job** tabs (suppliers and job seekers, not leads) and the **Architects** tab (an outbound call list with its own assignee).
10. A **search looks through every day** (the period cards and any chosen days step aside while it is used; the dates button keeps its words but is not lit), so a number that came in last week is found.
11. An **edit started from an older version of a lead is refused** (`SALES_CHANGED`): editing a detail or allotting the lead both count as a change. The person is shown the latest version and edits again.
12. **Dates (owner, 2026-11-06).** Cards: Today, Yesterday, Last 7 days, Last 30 days (the owner's "Last 1 month"), All time. The "Custom dates" button beside Source holds This month (to today), Last month (whole month) and From / To boxes (the phone's own date pickers, no later than today; either may be left empty). Chosen days win over a card; pressing a card drops them. All days are India time, like the received date. Yesterday is sent to the database as the day itself, never as the word alone (a database without 20270606000000 refuses the call instead of answering "all time"). On a phone the dates are the "Received on" section of the Filter sheet and, once chosen, the first (dark) chip of the card row; pressing it clears them.
13. **Allotted to, compact (owner, 2026-11-06).** The row is Everyone, Not allotted (the queue, one tap, with its "Allot waiting leads now" button) and one Person button. Its panel lists every person with how many leads they hold in the chosen days (a name with none fades); on a phone it is a bottom sheet. It holds any number of names, the row never scrolls (a scrolling row clips the panel), and a chosen person shows as avatar, name and count (the name is cut short on a narrow phone).

## 7. Key components & lib files

`src/components/salesLeads/`: `LeadMasterScreen`, `LeadTable`, `LeadPanel` (drawer, photos and files, history, edit), `LeadFileList` (`FileList`, `KindIcon`, `useFileLinks`, shared with the Lead Board popup), `AllotParts` (`AllotPicker`, `ConfirmChange`, `Holder`), `AddLeadScreen`, `LeadFields` (live number check, `DupCallout`, source chips, detail fields), `SalesFrame`, `useToast`, `useDialogFocus` (one keyboard layer for the panel and the confirmation: Escape, Tab trap, focus back), `LeadFilters` (since 2026-11-06: `DatesChip`, `DatesFields`, `PersonChip`, built on the shared `.fin-chip`; each closes on a choice, Escape and a press outside), `salesLeads.module.css`. `src/lib/salesLeads/`: `constants.ts`, `api.ts` (typed wrappers, error kinds), `validation.ts`, `format.ts`, `allot.ts` (the dropdown rule), `dateRange.ts` (what the list asks for, the words; the two month quick picks are the shared `src/lib/monthRangePresets.ts` presets, not a copy). Hook `src/hooks/useSalesAccess.ts`. The number rules are imported from `src/lib/exhibitionLeads/phone.ts`, not copied.

## 8. Decisions made & why

- Allocation left Add lead because the person who receives a lead is not always the person who decides who handles it; a lead can wait unallotted, and the "Not allotted" chip is the queue.
- Only a *change* asks, because the owner wants speed for the daily first allotment and protection against a name changed by mistake.
- Reads go through one page function so the period counts, the chip counts and the page agree.
- No notification, no export, no delete, no archive in this build: nothing asked for them.

## 9. Known traps

- **Migration number.** `20270523000000` is the Meta Ads weekly review (PR #592, merged), so this migration is `20270524000000` and is applied after it. Check `supabase migration list --linked` shows 523 applied first.
- A browser `<select>` on Chrome / Edge changes (and fires `change`) on an arrow key or a typed letter while closed. `AllotPicker` ignores a change that arrives within 100 ms of such a key (`isSelectNavigationKey`, `changeCameFromKey` in `allot.ts`); a person opens the list (click, Space, Enter, Alt+Down) and picks. It is judged by time, not by waiting for a key-up: on a Mac an arrow key opens the list and its key-up never reaches the select. Do not "simplify" this away. **Unchecked on a real iPhone:** its wheel picker applies the scrolled value when it is dismissed; for an unallotted lead that saves at once.
- **Dates and the deploy order.** `20270606000000` is safe to apply before the code (the live screen sends six arguments). If the code is merged first, Today / Last 7 / Last 30 / All time keep working; Yesterday and Custom dates show "The leads could not be loaded" and the Yesterday card shows a dash until it is applied. Never send `p_period: 'yesterday'` alone: an older database treats an unknown period as all time and would answer wrongly without an error.
- `.whoBar` must not scroll (`overflow` makes the Person panel clip). `globals.css` is not touched by this feature; the Finance chip (`.fin-chip`) and the phone filter sheet are reused as they are.
- The picker uses `aria-busy`, never `disabled`: a disabled control drops keyboard focus to `<body>` after every allotment.
- Edits and numbers: the shared phone rule accepts `+9710501234567` (a 0 left after +971) as a different number from `+971501234567`; the form refuses it (`numberError`) but the database does not, because the rule is shared and applied. The same for "Other" without a +.
- `text[] || 'literal'` in PL/pgSQL fails ("malformed array literal"); `update_sales_lead` uses `array_append`.
- Anything with an append-only trigger must not carry a foreign key with a referential action (see the events table).
- `received_on` and `lead_no` cannot be updated (trigger; identity). An import must `insert` with `overriding system value` for numbers and an explicit `received_on`.
- Landlines starting 2–5 are refused as "not a valid mobile number" (the shared phone rule).
- The registry's display name for `assign` is per module ("Assign Leads" here, "Assign Assets" in Assets); the drift check compares action keys only.

## 10. Tests

Date filter (2026-11-06): `src/lib/salesLeads/dateRange.test.ts`, `dateRangeMigration.test.ts`, the new cases in `api.test.ts` and `salesLeads.test.tsx` (dates button, Person button, screen wiring), and 7 checks at the end of `supabase/tests/sales_full_flow_pglite.mjs` (Yesterday and its count, ranges and open sides, days beat a period, the six-argument call still answers, holder counts follow the days, visibility unchanged, grants).

`src/lib/salesLeads/logic.test.ts`, `api.test.ts`, `migration.test.ts`; `src/components/salesLeads/salesLeads.test.tsx`; changed on purpose: `comingSoonModules.test.tsx`, `accessCatalog.test.ts`, the two migration ledgers in `participantAndOrderTotalSecurity.test.ts`. Database: `node supabase/tests/sales_lead_master_pglite.mjs <dir with @electric-sql/pglite>` (expected last line `all 46 checks passed`).

## 11. Open items

- Apply the migration (owner), then grant per person in Control Center: `view` + `create` to whoever enters leads; `assign` to whoever allots; Dhruv, Mohit and the others only `view` if they just read.
- **Import the 2024–2026 sheet** so the duplicate check knows the old numbers: a one-time script from an export the owner supplies, with a dry-run report of invalid numbers and repeated numbers (keep the earliest as the lead); then freeze the sheet on a cutover day.
- **Owner decision wanted:** the "Not allotted" chip and queue count only the selected period (Today by default), as the approved mock-up showed. A lead entered yesterday and never allotted shows in no default view. Option: make "Not allotted" always mean the whole register (and open All time). Not changed without the owner's yes.
- Lead Management (follow-ups, status, repeat enquiries) and the live link from the duplicate warning.
- Possible: a way for Admin to add a lead source without a migration; a CSV export; archiving a wrong lead.

## 12. Recheck before changing

Read the LATEST definition of each function (`grep -ln "function public.<name>" supabase/migrations/*`); `src/lib/permissions/modules.ts` (sales block); `supabase migration list --linked` for the apply state; run `src/lib/salesLeads/*.test.ts`, `src/components/salesLeads/salesLeads.test.tsx`, the in-memory Postgres suite, and `npm run permissions:check`.
- **Auto-allot switch on a phone (2026-11-15, owner: "wrap the auto-allot row on phones"; PR #799 squash-merged 10:36 IST as `e6663b40`, deployed 10:38 IST, verified live, no SQL).** The phone rule had `.whoBar { flex-wrap: nowrap }` with no overflow, so the admin's Auto-allot switch ran off the screen (263..409 at 390 px) and the shell's clip hid it. Now `flex-wrap: wrap`: the switch takes a second line. The row must never scroll (`salesLeads.test.tsx`: it would clip the person panel). Pinned by `src/app/phoneSweepLayout.test.ts`.

## 13. Add lead: two columns and the enquiry's files (2026-12-07)

Owner, 7 Dec 2026, with a screenshot of Add lead: "Need to given an option to attach images, documents (single or multiple) with drag and drop functionality, copy and paste functionality and redesign this section so that user does not have to scroll down ... 9 out of 10". Mock-up approved ("Yes, build it"); kept at `BOE-Development/temporary/add-lead-files-mock/`.

- **Layout.** `AddLeadScreen` is a panel 1180 px wide (`.wrapWide`) with two columns (`.addBody`, a `fieldset`): left Contact (number, source, name, email, location; `ContactFields`), right Enquiry (`RequirementField` with 5 rows, then `EnquiryFilesField`). One column below 900 px; on a phone the drop zone is one full-width "Add photos or files" button and the Save bar stays the fixed bar of the phone rules. `DetailFields` is now `ContactFields` + `RequirementField` (the Lead Master edit panel still uses `DetailFields`, unchanged).
- **Files** (`AddLeadFiles.tsx`): `useEnquiryFiles` keeps the picked files in the browser (previews for JPG / PNG / WebP) and checks them with the same `sortIncoming` rule as an update (10 files, 10 MB, the fourteen types). `usePageFiles` takes a drop anywhere on the window and a paste anywhere on the page; a paste into a text box that also carries text stays text (Excel and Word put a picture of what was copied on the clipboard too). While the form is saving or locked a dropped file is still caught, so the browser never opens it in place of the form.
- **Saving.** `createLead` first. Then each file uploads to `<lead id>/<random>-<name>` in `sales-lead-files` (photos made smaller first) and `add_sales_lead_enquiry_files` puts all of them on the lead in one call. A duplicate number uploads nothing. If any upload fails, the lead is saved, the form locks (`fieldset disabled`) and the bar offers "Try the files again" or "Go on without them" (the files that did go up are kept). Leaving the page with uploaded but unattached files deletes them (the uploader may, while a file is on no entry).
- **Database (`20270923000000_sales_add_lead_files.sql`, functions only).** `sales_lead_files_can_write` keeps its old rule and adds: the person who added the lead, for 30 minutes after `created_at`. `add_sales_lead_enquiry_files(p_id, p_files)` (needs `create`; only the lead's own creator within those 30 minutes; same file checks as `add_sales_lead_comment`; at most 10 files across the enquiry) writes ONE `sales_lead_activities` row, kind and outcome `note`, note "Photos and files from the enquiry.", `prior` = the lead as it is, directly and NOT through `sales_lead_record`: no stage, follow-up, last activity, contact or try moves. Day Close counts only `call` and `whatsapp`, and the quotation checks only `quotation`, so the entry is never counted as work. The Lead Board feed shows it with its files as it shows an update.
- **Doors.** Upload into a lead's folder: before, the holder, an Admin or somebody with `assign`, on an open allotted lead; now also the lead's creator for 30 minutes (database, storage policy). Attaching file rows: before, only `add_sales_lead_comment`; now also `add_sales_lead_enquiry_files`, for the creator only (database). Reading files: unchanged (whoever sees the lead). Deleting: unchanged (the uploader, while on no entry).
- **Rehearsal.** On the live database in a rolled-back transaction as an Admin: 13 checks (creator uploads to an unallotted new lead; empty list, repeated file, other folder, never-uploaded object and somebody else's lead refused; two files saved on one entry with sizes from the stored objects; the lead row identical before and after; `get_sales_lead` returns the files; an eleventh file refused). Proved the checks run by making them fail on purpose; no residue afterwards. **APPLIED 2026-12-07 15:47 IST** (`db push --linked`, the dry run listed only this file; recorded, both functions present, `anon` cannot call the new one).
- **Not done.** Files on "record a repeat enquiry" (the duplicate-number case): done in section 14. The Lead Master drawer (`LeadPanel`) did not list files: done in section 15. Not seen signed in or in a browser; the 30-minute window was not exercised past its end.
- **Tests.** `src/components/salesLeads/addLeadFiles.test.tsx` (migration shape, screen wiring, the field rendered); `src/lib/salesLeads/migration.test.ts` reads the new migration; both migration ledgers in `participantAndOrderTotalSecurity.test.ts`.

## 14. Repeat enquiry with files (2026-12-07)

The owner: "Add files to the repeat enquiry too". When the number is already a lead, Add lead offers "Same customer: record a repeat enquiry"; the photos and files queued on the form now go to that lead with it.

- **Screen.** The button reads "... record a repeat enquiry with N files" when files are queued. `AddLeadScreen.repeatEnquiry` records the enquiry once per lead (a retry after a failed file does not record it twice), then uploads the files into that lead's folder and attaches them with `add_sales_lead_enquiry_files`. While it runs the files are locked and the page takes no drops. If a file fails, the callout says "The enquiry is recorded. ..." and the button stays for a retry. Done reads "Recorded with N files."
- **Database (`20270924000000_sales_repeat_enquiry_files.sql`, functions only, same signatures and grants).** `sales_lead_files_can_write` keeps both earlier ways in and adds: whoever has an `enquired_again` event on the lead (`sales_lead_events.actor`) in the last 30 minutes. `add_sales_lead_enquiry_files` accepts that person too (the creator within 30 minutes still works); anyone else gets `SALES_NOT_FOUND`. The entry reads "Photos and files from the repeat enquiry." and, as before, moves nothing on the lead. The 10-file limit counts this person's enquiry-file entries on the lead in the last 30 minutes. The recorder often neither holds nor sees the lead: the holder sees the files on the Lead Board.
- **Rehearsed** on the live database in a rolled-back transaction as a manager without `assign`, on a lead nobody holds: no upload and no attach before the enquiry, upload and attach after it, the entry's words, the lead unchanged, 11 files refused, a new lead still works; then no residue.
- **Not done.** If a file failed for one existing lead and the person then changes the number to another existing lead, the uploaded files point at the first lead's folder and the attach is refused ("Check the files and try again"); remove and add them again. Not seen signed in or in a browser.

## 15. Photos and files in the Lead Master drawer (2026-12-07)

The owner: "Show the files in the Lead Master drawer too".

- **Screen only, no SQL.** `get_sales_lead` already returned every update with its files to anyone who may open the lead (the drawer and the Lead Board popup make the same call, behind the same `sales_lead_visible` gate), and `sales_lead_files_can_read` lets the same people read the objects. `LeadDetail` now names the `activities` it was already getting.
- **What shows.** A "Photos and files (N)" section between Details and History, only when the lead has files: one row per update that brought some, newest first, with who added them and when ("From ClickUp" for imported ones), then the files exactly as on the Lead Board (pictures as squares, other files as chips with name and size, each opening in a new tab).
- **Shared code.** `FileList`, `KindIcon` and the link signing (`useFileLinks`: one `createSignedUrls` call, five-minute links, nothing asked for a lead with no files) moved from `WorkPanel.tsx` to `LeadFileList.tsx`, so the drawer does not load the popup. The popup's behaviour is unchanged.
- **Not done.** Not seen signed in or in a browser.

## 14. Add lead for a new quotation (2026-12-09, branch `feat/quote-new-lead`, no SQL)

New quotation can now add a missing lead in its own window (dossier 29 "New lead without leaving"), using this module's `LeadFields` pieces and `create_sales_lead`, so the rules are the same: one lead per number, a salesperson keeps the lead, anybody else's waits to be allotted. Its link "Open the full Add lead in Sales" opens `/sales/lead-master/new?for=quotation`: a callout ("Adding the lead for a new quotation", with a link back without saving), the save button reads **Save lead and make the quotation**, "Save and add another" is hidden, and after saving (files included) the person lands on `/quotations?new=1&lead=<id>` with the lead chosen instead of the Lead Master. `src/app/sales/lead-master/new/page.tsx` wraps the screen in Suspense (`useSearchParams`). Without `?for=` nothing changes.

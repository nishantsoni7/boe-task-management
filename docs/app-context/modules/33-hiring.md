# 33. Hiring (resume bank: every applicant, by department and role)

Written 2026-12-18 from the build of piece 1, branch `feat/hiring-resume-bank`. Migration `20271034000000_hiring_resume_bank.sql` was **APPLIED to production by the owner on 18 Dec 2026** (`supabase db push --linked`; checked at 12:50 IST: recorded in the migration ledger, 10 departments, 40 roles, private bucket, module `live`, the new sources in the CHECK). Before that it was rehearsed on the live database inside a rolled-back transaction, zero residue. The module is invisible to everyone, Admin included in the launcher sense of "nobody else", until a person is granted `view` in Control Center.

**Piece 2, stages and sorting** (branch `feat/hiring-stages`, migration `20271035000000_hiring_stages.sql`, **APPLIED by the owner on 18 Dec 2026**, checked 19:01 IST: recorded in the ledger, 5 stage columns, `set_hiring_stage` callable by signed-in users only, the `stage` event kind, the new list function): see §3a. The owner chose it on 18 Dec 2026 ("start piece 2", answer "Stages and sorting"). Numbering note: the plan doc calls stages piece 3 and intake piece 2; the owner chose stages to come next, so the doc's piece 2 (apply page and intake) is still open.

**Piece 5, the AI resume reader** (branch `feat/hiring-ai-reader`, migration `20271041000000_hiring_ai_reader.sql`, **APPLIED by the owner on 19 Dec 2026**, checked 11:43 IST: in the ledger, four new columns, the function for signed-in users only): see §3e. The owner said "start piece 5" on 19 Dec 2026 and chose: read on upload and on a button, **Claude Haiku 5.5** (the cheapest), and the must-have check included.

**Piece 4b, offer, Make staff, For you** (LIVE #1308; branch `feat/hiring-offers`, migration `20271038000000_hiring_offers.sql`, **APPLIED by the owner on 19 Dec 2026**, checked 10:43 IST: in the ledger, five offer columns, the function for signed-in users only): see §3d. The owner said "start piece 4b" on 19 Dec 2026 and chose the For you card ONLY for reminders: phone alerts were never switched on (no push secrets in Vault, 0 of 14 staff subscribed), so no Hiring alert category was built.

**Piece 4a, interviews** (LIVE #1307; branch `feat/hiring-interviews`, migration `20271037000000_hiring_interviews.sql`, **APPLIED by the owner on 18 Dec 2026**, checked 20:25 IST: in the ledger, four tables with RLS and no browser read, functions for signed-in users only, the widened resume read rule): see §3c. The owner said "start piece 4" on 18 Dec 2026 and chose two parts (4a interviews, scorecards and private remarks; 4b offer, joining, Make staff and alerts) and that interviewers see only their own candidates.

**Piece 3, openings** (LIVE, #1305; branch `feat/hiring-openings`, migration `20271036000000_hiring_openings.sql`, **APPLIED by the owner on 18 Dec 2026**, checked 19:26 IST: in the ledger, both tables, the two new columns, the functions for signed-in users only, no direct writes, the new list): see §3b. The owner said "start piece 3" on 18 Dec 2026; this is the rest of the plan doc's piece 3 (vacancies), whose stages shipped as piece 2.

The plan for all six pieces is the owner's private doc "BOE One Hiring: resume bank and interview plan" (claude.ai artifact, 18 Dec 2026). Not built: Hiring Today's interview and scorecard parts (piece 4), configurable screening questions, interviews and scorecards, AI reading of resumes, the apply page and ad feeds.

## 1. Purpose & users

- In December 2026 several long-serving staff resigned. The owner wants to hire well and keep every applicant for years: Jasvi runs the job ads (Instagram, Facebook, LinkedIn, Naukri, Apna, free portals) and gets many resumes; until now they lived in Gmail and WhatsApp.
- Users and access levels (Control Center, per employee, nobody by default; the Admin role holds all four):
  - `view` = Viewer: open Hiring, read every candidate, resume, salary and note.
  - `create` + `edit` = Contributor (Jasvi): add candidates, upload resumes in bulk, import a portal's Excel/CSV, correct a candidate, add or remove files.
  - `approve` = Manager: add, rename and switch off departments and roles.
- **Owner's answers to the plan's questions (18 Dec 2026):**
  - Applications come from WhatsApp, Instagram, Meta ads, Google Forms and job sites; the portals in use are **Indeed and WorkIndia**. `meta_ad` and `google_form` were added to the source list for this.
  - There is no hiring email address yet; the owner can create one (needed only for piece 6's inbox feed).
  - Access: Jasvi for now, changed per person in Control Center (as built).
  - Salaries are visible to everyone with access: **yes**.
  - People not hired are kept for **24 months**. Piece 2 LISTS them ("No activity for 24 months": not joined, no history line for 24 months); nothing archives or deletes them yet. `shortcut:` nobody can qualify before Dec 2028, so the delete step is built when the list first fills.
  - Not answered yet: changes to the department and role list (the seed stays), the AI resume reader (piece 5), and whether the "Job" and "Worker" tabs of the old Leads Master sheet are job seekers to import.
- Still decided on the owner's behalf in piece 1: no stages, no privacy delete, no notifications or For you cards (nothing waits on a person yet).

## 2. Status

- Built and verified: in-memory Postgres (28 checks, `supabase/tests/hiring_resume_bank_pglite.mjs`), the whole migration rehearsed on the linked database inside BEGIN…ROLLBACK (18 Dec 2026, the self-check ran, zero residue afterwards), `tsc`, `eslint`, `src/lib/hiring/hiring.test.ts` (10), and 1405 tests that read the changed files. **Not seen on screen.**

## 3. The model (`20271034000000`)

- `hiring_departments` (name unique in any case, sort, `is_active`) and `hiring_roles` (per department, name unique in any case within it). Seeded: 10 departments and 40 roles for a furniture maker (Production (factory) 9, Quality 2, Operations and dispatch 5, Sales 5, Design 4, Marketing and social media 5, Purchase 2, Accounts and finance 3, HR and admin 3, Management 2). Nothing is ever deleted: switched off = hidden from new choices, kept on people who have it.
- `hiring_candidates`: `candidate_no` (shown as #12), name, `phone_e164` (normalised by `normalize_lead_phone`, **unique when present**), email, city, current company, `current_job_title` (not `current_role`: reserved word), total and furniture experience (years, one decimal, 0–60), current and expected salary (whole rupees **a month**), notice period, languages, `skills text[]` (≤30, de-duplicated in any case), rating 1–5, summary (≤300), notes (≤4000), `source` (CHECK list of 19 keys, mirrored in `src/lib/hiring/constants.ts` SOURCES, pinned by a test), `source_detail`, `consent_at` / `consent_how`, `submission_id` (idempotent create).
- A candidate may have **no phone**: a bulk-uploaded resume is named from its file name and shows "Needs details" until someone reads it. The list filter `needs_details` finds them.
- `hiring_candidate_roles` (many roles per person, ≤10), `hiring_candidate_files` (path `<candidate id>/<token>-<name>`, ≤30 per person, 10 MB, PDF / Word / JPEG / PNG / WebP / HEIC; kind resume / portfolio / work_photo / other), `hiring_candidate_events` (append-only by trigger: added, edited (field NAMES only, never values, so salaries stay out of the history), files_added, file_removed, imported).
- Private bucket `hiring-files`. Read: anyone who can read Hiring. Upload: `create` or `edit`, only into an existing candidate's folder, one level deep. Delete a stored object: only after `remove_hiring_file` has removed its row.

## 3a. Stages (`20271035000000`, piece 2)

- `hiring_candidates` gains `stage` (`new`, `screening`, `shortlisted`, `interview`, `offer`, `joined`; exits `talent_pool`, `not_suitable`, `withdrew`; default `new`, everyone already in the bank starts there), `stage_reason` (only and always with `not_suitable`, constraint `hiring_candidates_stage_reason_pair`; 9 reasons: salary too high, too little experience, wrong location, no furniture experience, poor communication, did not come, changes jobs too often, failed the trade test, other), `stage_note` (≤300; required with the reason `other`; each move writes its own, the history keeps the old), `stage_changed_at`, `stage_changed_by`.
- Any stage can move to any other. `set_hiring_stage(id, stage, reason, note)` needs `edit` (Contributor); a repeat of the same move writes nothing. Each move is a history line of kind `stage` with from, to, reason and note.
- `hiring_candidate_list` gains `stage` (a key or `idle`) and answers `counts.stages_all`, `counts.by_stage`, `counts.idle`. Department counts ignore the department and role filters; stage counts ignore the stage filter. `idle` = not joined and the newest history line (or the created time) is over 24 months old. The search also reads the stage note.
- Screens: a stage row on `/hiring` (`?stage=`), a stage tag on every card, Shortlist / Pool / Not suitable buttons on each card while the New stage is chosen (Contributor only; Not suitable opens the reason list), and on the candidate page a clickable stage bar (`StageControls.tsx`). "No activity for 24 months" shows only when someone qualifies.
- Verified: PGlite 37 checks (the piece 1 suite extended), the migration rehearsed on the live database in BEGIN…ROLLBACK (zero residue, 18 Dec), `tsc`, `eslint`, `hiring.test.ts` 12, 103 tests that read the changed files. Not seen on screen.

## 3b. Openings (`20271036000000`, piece 3)

- `hiring_openings`: `opening_no` (#3), `role_id` (required), optional `title`, `seats` 1–99, `urgent`, `salary_min` / `salary_max` (rupees a month, min ≤ max), `must_haves text[]` (≤5, each ≤80, trimmed and de-duplicated), `target_date`, `notes` (≤2000), `status` open / on_hold / closed with `closed_at` set exactly when closed. Opened, changed and closed only with `approve` (Manager), as the plan says.
- `hiring_candidate_openings` (candidate, opening, added_by, added_at): who is put forward for which opening; a Contributor (`edit`) adds or removes; a closed opening takes nobody new. A person's stage stays one per person, so an opening's counts are its people grouped by their stage ("Applied 5 · Shortlisted 2 · Interview 1 · Offer 0 · Joined 0").
- The screening call: `hiring_candidates` gains `will_relocate` (yes / no / maybe) and `leaving_reason` (≤300). `save_hiring_screening` writes those plus expected salary, notice period and furniture experience, nothing else; the history line `screened` names the fields, never the values. `save_hiring_candidate` (the edit form) never touches the two new columns. The five questions are fixed, not configurable (plan's Settings item not built).
- `hiring_candidate_list` gains `opening_id`, `not_opening_id` and the stage `not_joined`. "From your pool" on an opening = role, not on it, not joined.
- Event kinds `opening_added`, `opening_removed` (detail `opening_no`), `screened` (detail `fields`).
- Screens: `/hiring/openings` (`OpeningsScreen`: a today strip — new today by source, waiting in New, in screening, shortlisted — then Open / On hold / Closed with counts), `/hiring/openings/new` and `/[id]/edit` (`OpeningFormScreen`, Manager), `/hiring/openings/[id]` (`OpeningDetailScreen`: the people on it by stage with "Take off this opening", and From your pool with "Put forward"). The candidate page gains "Screening call" and "Openings" (`CandidateOpeningsAndScreening.tsx`). Nav item "Openings". Openings are read directly from the tables (policies check access), with the stage of each person embedded.
- Verified: PGlite 45 checks, the migration rehearsed live in BEGIN…ROLLBACK (zero residue, 18 Dec), `tsc`, `eslint`, `hiring.test.ts` 14, 1424 tests that read the changed files or scan routes. Not seen on screen.

## 3c. Interviews, scorecards, private remarks (`20271037000000`, piece 4a)

- `hiring_interviews` (round `phone_round|first_meeting|trade_test|design_task|owner_round`, `scheduled_at`, place `office|factory|video|phone` + `place_detail`, notes, optional `opening_id`, status `booked|done|no_show|cancelled`), `hiring_interview_panel` (1–5 active staff), `hiring_scorecards` (one per interviewer per round: five points 1–5, `salary_fit` `within|a_little_above|too_high`, `decision` `strong_yes|yes|maybe|no`, remarks), `hiring_private_notes` (one per person per candidate).
- **All four tables are closed to the browser** (RLS on, no policy, no grant): every read is a function, because the blind rule and private notes cannot be a policy a Viewer could read around.
- **Interviewers need no Hiring access.** A panel member of a round that is not cancelled sees that round, that candidate's details and files (`hiring_file_can_read` now also admits them) and the round's cards; nothing else. Their pages are `/my-interviews` and `/my-interviews/[id]`, OUTSIDE `/hiring` and its ModuleGuard (sign-in gate only, `src/app/my-interviews/layout.tsx`). Hiring Viewers open the same round page.
- **Blind cards:** `hiring_cards(round, viewer)` returns nothing to a panel member who has not submitted; anyone else (Viewers, admin) sees all. A card can be corrected; the history logs one `interview`/`scorecard` line per card and never its scores or remarks.
- Booking a person in New, Screening or Shortlisted moves them to Interview (logged as a stage move, note "Interview booked"). Changing the time logs `moved`; the panel is replaced on a change.
- Private remarks: read by the author only, never in the history; empty text deletes.
- Overdue: `hiring_overdue_scorecards()` lists rounds booked or done more than 24 hours ago with a panel member's card missing; shown on the Openings page.
- Screens: candidate page "Interviews" (`CandidateInterviews.tsx`: rounds, Book/Change, Came / Did not come / Cancel / Undo, Send invite opens WhatsApp with the message ready, Copy link for interviewers) and "My private remarks"; `MyInterviewsScreen`, `InterviewScreen` (scorecard form). The shell shows Resume Bank and Openings only to Hiring Viewers (`canView`), and My Interviews to everyone; `useHiringAccess` no longer retries a refused access check.
- Not in 4a: a For you item and the one-hour alert (interviewers get the copied link for now), offer and joining, Make staff.
- Verified: PGlite 55 checks, live rehearsal in BEGIN…ROLLBACK (zero residue), `tsc`, `eslint`, 16 Hiring unit tests, 1438 related tests. Not seen on screen.

## 3d. Offer, Make staff, For you (`20271038000000`, piece 4b)

- `hiring_candidates` gains `offer_salary` (rupees a month), `offer_joining_date`, `offer_status` (`offered|accepted|declined`), `offer_reason` (declined only, CHECK pair), `offer_changed_at`. `save_hiring_offer(candidate, p)` needs `edit`; making an offer moves New/Screening/Shortlisted/Interview to Offer; accepting or declining moves nobody. History `offer` names fields and status, never the salary. The edit form (`save_hiring_candidate`) keeps the offer.
- Candidate page **Offer** section (`CandidateOffer.tsx`). **Make staff** (admin only, once accepted or Joined) hands name, phone and email to Control Center's Add member dialog through sessionStorage (`src/lib/hiring/makeStaff.ts`, never the URL) and opens `/admin/control-center/people?new=1`; `MembersWorkspace`'s `AddMemberDialog` takes it once. The team, password and joining date are not filled (the dialog has no joining-date field).
- **For you** item `hiring_interviews` (everyone, Optional): `hiringInterviewCards` in `forYouWork.ts` from `my_hiring_interviews` — booked rounds in the next 48 h (urgent within the hour), then cards owed after a round (urgent after 24 h). Read in `useForYouWork` with the clock taken when the answer arrives (minute poll).
- Not built: interview alerts or phone pushes (see above), a link from the candidate to the new staff record.
- Verified: PGlite 60 checks, live rehearsal in BEGIN…ROLLBACK (zero residue), `tsc`, `eslint`, 18 Hiring unit tests, 1814 tests that read the changed files. Not seen on screen.

## 3e. The AI resume reader (`20271041000000`, piece 5)

- Route `POST /api/hiring/read-resume { candidateId }` (`src/app/api/hiring/read-resume/route.ts`): needs Hiring `edit` (`hiring_my_access().can_edit`); every read is made as the caller. It takes the newest file marked resume (else the newest file), downloads it from `hiring-files`, and sends it once to Claude (`HIRING_RESUME_MODEL`, default `claude-haiku-5-5`, effort low, structured output, no fallbacks: Haiku has none). PDF goes as a document, JPG/PNG/WebP as an image (Anthropic refuses images over 5 MB), `.docx` as its text (`docxText`, fflate). Old `.doc` and HEIC are not read: the answer says so. Rate guard 60 a minute per person (per instance). Pure parts in `src/lib/hiring/resumeReader.ts` (prompt, schema, `cleanReading`, `docxText`, `pickResume`).
- `save_hiring_ai_reading(candidate, p)` (edit) FILLS ONLY EMPTY BOXES: name (only on the first reading of a person with no phone, i.e. a file-name guess), phone (never one already on another candidate: the answer names that candidate's number instead), email, city, company, job title, experience, furniture experience, languages, summary (the "why this person" box), skills (only when empty), one role (only when the person has none, active only). Sets `ai_read_at`. History `ai_read` names the boxes filled; nothing filled, nothing logged. Never changes a stage.
- Must-haves: `hiring_candidate_openings` gains `fit_for` (the must-haves as checked), `fit_missing`, `fit_checked_at`. The route sends the must-haves of every non-closed opening the person is on; the function keeps a check only while the opening's list is unchanged. Screens show "Fits 4 of 5 · missing: …" or "Must-haves changed: check again" (`fitLine`, constants.ts), on the candidate's Openings section and the opening page.
- When it runs: after each resume in Upload Resumes (one at a time; a failure never fails the upload), after files are added on the candidate page or the new-candidate form, after putting someone forward for an opening with must-haves, the **Read with AI** button (candidate page) and **Check N against the must-haves with AI** (opening page).
- Verified: PGlite 66 checks, live rehearsal in BEGIN…ROLLBACK (zero residue), `tsc`, `eslint`, 23 Hiring unit tests, 1029 related tests. NOT verified: a real call to the AI service (the first upload after release is the test) and the screens signed in.

## 4. Doors (all SECURITY DEFINER, `auth.uid()`, anon refused)

| Function | Needs | What |
|---|---|---|
| `hiring_my_access()` | view | `{can_create, can_edit, can_manage}` for the screens |
| `hiring_candidate_list(p_filter)` | view | q (every word, any order: name, phone digits, email, city, company, job, skills, roles, notes, source detail), department (or `unsorted`), role, source, rating_min, exp_min/max, salary_max (keeps people with no expected salary), needs_details, from/to, sort, limit ≤200, offset → `{total, counts{all, unsorted, by_department}, rows}` |
| `get_hiring_candidate(id)` | view | candidate, roles with department, files, history newest first with names |
| `save_hiring_candidate(submission, id, p)` | create / edit | create (idempotent; an existing number returns `duplicate` and the holder, nothing added) or update (replaces EVERY field: send them all; another person's number → `HIRING_DUPLICATE_PHONE`); `role_ids` left out = unchanged on update; `consent` true/false/left out |
| `add_hiring_files(id, files)` | view + (create or edit) | records files already uploaded; ≤10 a call; the storage object must exist; a repeat is skipped |
| `remove_hiring_file(file id)` | edit | removes the row, logs it, returns the path for the client to delete |
| `import_hiring_candidates(source, detail, rows)` | create | ≤1000 rows; each needs a name and a phone; `{created, duplicates[{row,id,full_name}], refused[{row,why}]}`; importing the same file twice adds nothing |
| `save_hiring_department` / `save_hiring_role` | approve | add, rename, switch on/off |
| `set_hiring_stage(id, stage, reason, note)` | edit | piece 2: one move; `{status: moved|unchanged, stage, stage_reason}` |
| `save_hiring_opening(id, p)` | approve | piece 3: open (id null) or replace an opening; `{id, opening_no, status}` |
| `set_hiring_candidate_opening(candidate, opening, on)` | edit | piece 3: put forward / take off; `{status: added|removed|unchanged}` |
| `save_hiring_screening(candidate, p)` | edit | piece 3: the five call answers; `{status: saved|unchanged}` |
| `hiring_people()` | edit | piece 4a: active staff to pick interviewers from |
| `save_hiring_interview(id, p)` | edit | piece 4a: book (id null) or change a round; `{id, interview_no}` |
| `set_hiring_interview_status(id, status)` | edit | piece 4a: came / did not come / cancelled / back to booked |
| `save_hiring_scorecard(round, p)` | panel member | piece 4a: own card, no Hiring access needed; `{status: submitted|updated}` |
| `save_hiring_private_note(candidate, body)` | view | piece 4a: own remark; empty removes |
| `my_hiring_interviews()` | signed in | piece 4a: the rounds the caller sits on |
| `get_hiring_interview(id)` | view, or panel member | piece 4a: one round, candidate, files, visible cards |
| `hiring_candidate_interviews(candidate)` | view | piece 4a: every round plus the caller's own remark |
| `hiring_overdue_scorecards()` | view | piece 4a: cards missing 24 h after a round |
| `save_hiring_ai_reading(candidate, p)` | edit | piece 5: fills empty boxes and must-have checks from the AI route; `{filled, phone_taken_by, fits}` |
| `save_hiring_offer(candidate, p)` | edit | piece 4b: salary, joining date, offered / accepted / declined; `{status: saved|unchanged}` |

Errors start `HIRING_FORBIDDEN`, `HIRING_NOT_FOUND`, `HIRING_DUPLICATE_PHONE`, `HIRING_INVALID: <words>`; `src/lib/hiring/api.ts` turns them into sentences.

## 5. Pages (`src/app/hiring/`, shell `components/layout/HiringLayout.tsx`, styles from `vendors.module.css` plus `components/hiring/hiring.module.css`)

| Route | Screen |
|---|---|
| `/hiring` | `CandidateListScreen`: departments with counts plus Not sorted (a side list from 1100px, a dropdown below), stages as one bar of counts, one toolbar (search, role, experience, salary, sort; rating, source and Needs details under More), one row per person with Call, WhatsApp and, while New, Shortlist / Pool / Not suitable (columns when the list is 960px wide, stacked below), paging; all in the URL (`?dept=&role=&q=&needs=1…`) |
| `/hiring/new` | `CandidateFormScreen`: resume files first, then the person, roles (chips grouped by department), work, source and consent, our view (rating, one line, notes); only the name is required |
| `/hiring/upload` | `UploadScreen`: (1) many resume files, one candidate each, named from the file name, with a shared source and optional role; one at a time, retry reuses the same submission id; (2) a portal's .xlsx/.xls/.csv: the heading row is found by its words (`importSheet.ts`), five rows previewed, imported 500 at a time |
| `/hiring/[id]` | `CandidateDetailScreen`: identity with one next-step button, deciding facts, a stage bar (`StageBar`, asks before moving), tabs (profile with the resume inline, interviews, offer, all details, history), side column (screening call, openings, `MyRemarks`), Previous / Next from the list page it was opened from (`listOrder`); 5-minute signed links |
| `/hiring/[id]/edit` | `CandidateFormScreen` with the id |
| `/hiring/settings` | `HiringSettingsScreen`: departments and roles (Manager) |

## 6. Traps

1. An edit sends every field: `save_hiring_candidate` replaces the row. `formFromDetail` fills the form from `get_hiring_candidate`.
2. Bulk-uploaded resumes have no phone, so uploading the same file twice makes two people. The Excel import is safe to repeat; the resume upload is not.
3. Portal salaries: `readMonthlySalary` reads lakhs, "k" and any plain figure of 2,00,000 or more as a YEARLY CTC and divides by 12 (a `shortcut:` comment marks it).
4. The source list lives in two places (table CHECK and `SOURCES`); `hiring.test.ts` pins them equal. Same for the bucket's file types and size.
5. `permissions:check` reads the live database, so it fails until the migration is applied.
6. Every new migration must be added to the two lists in `src/lib/finance/participantAndOrderTotalSecurity.test.ts`, or CI `verify` fails (hit on #1302).
7. The stage and reason lists live in the table CHECKs and in `constants.ts` (`STAGES`, `NOT_SUITABLE_REASONS`); `hiring.test.ts` pins them equal.
8. `/my-interviews` must stay outside `/hiring`: under `/hiring` the ModuleGuard would turn away the interviewers it exists for. Its safety is entirely in the database functions.
9. Postgres reads words like `tomorrow` as a real time, so a booking-time test needs truly invalid text.
10. Phone alerts are not configured on the live database (no `push_dispatch_url` / `push_dispatch_secret` in Vault on 19 Dec 2026). Any Hiring alert would reach inboxes only; a new alert type also needs its own inbox category (see the Incentives one, #1083).
11. The AI reader bills the shared `ANTHROPIC_API_KEY` credit (see the cost estimate in the changelog); when the credit runs out every AI route fails together with "credit balance is too low" and the upload still succeeds, with that sentence under each resume.

## 7. Next pieces (plan, not built)

Stages (piece 2, §3a; the delete after 24 months is not), openings (piece 3, §3b) interviews with scorecards and private remarks (piece 4a, §3c) and the offer, Make staff and the interviewers' For you card (piece 4b, §3d) are built; the AI resume reader (piece 5, §3e) is built. Still to come: interview alerts once phone alerts are switched on, 6 an apply page and ad feeds (Meta lead forms, a Gmail label).

## Strengths and weaknesses (20271050000000, owner 22 Dec 2026)

- `hiring_candidates.strengths` and `.weaknesses` (each up to 1000 characters). `save_hiring_assessment(candidate, p)` needs `edit`, replaces both, and logs `edited` with the box names only. The edit form never touches them.
- Candidate page: "Strengths and weaknesses" heads the right-hand column (`Assessment` in `CandidateOpeningsAndScreening.tsx`).
- The search box reads both (`hiring_candidate_list`). It still does not read scorecard remarks, the Not suitable reason list, leaving reason or private remarks.

## Reject reasons (`20271081000000`, owner 28 Dec 2026)

- Not suitable reasons also include `over_experienced` and `age_limit` (11 in all); this replaces the count of 9 in §3a. The latest CHECK and `set_hiring_stage` are in this migration, as is the latest `hiring_candidate_list`.
- List rows carry `stage_note`; a Not suitable row shows it as "Why: …".
- The migration re-filed old `other` rows by their note (age, too much experience, other city/state, fresher). The history keeps the original `other`.

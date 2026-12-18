# 33. Hiring (resume bank: every applicant, by department and role)

Written 2026-12-18 from the build of piece 1, branch `feat/hiring-resume-bank`. Migration `20271034000000_hiring_resume_bank.sql` was **APPLIED to production by the owner on 18 Dec 2026** (`supabase db push --linked`; checked at 12:50 IST: recorded in the migration ledger, 10 departments, 40 roles, private bucket, module `live`, the new sources in the CHECK). Before that it was rehearsed on the live database inside a rolled-back transaction, zero residue. The module is invisible to everyone, Admin included in the launcher sense of "nobody else", until a person is granted `view` in Control Center.

**Piece 2, stages and sorting** (branch `feat/hiring-stages`, migration `20271035000000_hiring_stages.sql`, **APPLIED by the owner on 18 Dec 2026**, checked 19:01 IST: recorded in the ledger, 5 stage columns, `set_hiring_stage` callable by signed-in users only, the `stage` event kind, the new list function): see §3a. The owner chose it on 18 Dec 2026 ("start piece 2", answer "Stages and sorting"). Numbering note: the plan doc calls stages piece 3 and intake piece 2; the owner chose stages to come next, so the doc's piece 2 (apply page and intake) is still open.

The plan for all six pieces is the owner's private doc "BOE One Hiring: resume bank and interview plan" (claude.ai artifact, 18 Dec 2026). Not built: vacancies, interviews and scorecards, AI reading of resumes, the apply page and ad feeds.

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
- Screens: a stage row on `/hiring` (`?stage=`), a stage tag on every card, Shortlist / Pool / Not suitable buttons on each card while the New stage is chosen (Contributor only; Not suitable opens the reason list), and on the candidate page a Stage section with "Move to" (`StageControls.tsx`). "No activity for 24 months" shows only when someone qualifies.
- Verified: PGlite 37 checks (the piece 1 suite extended), the migration rehearsed on the live database in BEGIN…ROLLBACK (zero residue, 18 Dec), `tsc`, `eslint`, `hiring.test.ts` 12, 103 tests that read the changed files. Not seen on screen.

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

Errors start `HIRING_FORBIDDEN`, `HIRING_NOT_FOUND`, `HIRING_DUPLICATE_PHONE`, `HIRING_INVALID: <words>`; `src/lib/hiring/api.ts` turns them into sentences.

## 5. Pages (`src/app/hiring/`, shell `components/layout/HiringLayout.tsx`, styles from `vendors.module.css` plus `components/hiring/hiring.module.css`)

| Route | Screen |
|---|---|
| `/hiring` | `CandidateListScreen`: department tabs with counts plus Not sorted, one search box, filters (role, experience, expected salary, rating, source, Needs details), sort, paging; all in the URL (`?dept=&role=&q=&needs=1…`) |
| `/hiring/new` | `CandidateFormScreen`: resume files first, then the person, roles (chips grouped by department), work, source and consent, our view (rating, one line, notes); only the name is required |
| `/hiring/upload` | `UploadScreen`: (1) many resume files, one candidate each, named from the file name, with a shared source and optional role; one at a time, retry reuses the same submission id; (2) a portal's .xlsx/.xls/.csv: the heading row is found by its words (`importSheet.ts`), five rows previewed, imported 500 at a time |
| `/hiring/[id]` | `CandidateDetailScreen`: call / WhatsApp / email, roles, resume preview (`AttachmentPreviewModal`, 5-minute signed links), details, history |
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

## 7. Next pieces (plan, not built)

Stages are built (piece 2, §3a; the delete after 24 months is not). Still to come: 3 vacancies and matching from the pool, 4 interviews, scorecards and the owner's private remarks, Make staff, 5 AI reading of resumes (Claude API credits, roughly Rs 1–2 a resume), 6 an apply page and ad feeds (Meta lead forms, a Gmail label).

# 12 - Notifications

Verified against checkout `852e0493`. Unverifiable claims are labelled "(unverified, from memory)". Where code analysis suggests a latent defect
that cannot be confirmed without production data, it is marked "(code-verified, runtime unverified)".

## 1. Purpose & users

One shared `public.notifications` table feeds a per-module inbox and unread badge for every module except Sample Tracking (own table). Every employee has
their own inbox; the feed shows only rows addressed to them (`user_id = caller`). Admins additionally trigger most "admin notified" events.

| Surface | Category | Page |
|---|---|---|
| Task Management | `task` (default) | `/notifications` (DashboardLayout) |
| Finance | `finance` | `/finance/notifications` |
| Order Management | `order` | `/orders/notifications` |
| Assets & Access | `asset` | `/assets-access/notifications` |
| Attendance & Payroll | `attendance_payroll` | `/attendance/notifications`, `/payroll/notifications`, `/my-issues/notifications` |
| Review Workflow | `review` | `/customer-reviews/notifications` |
| Inventory | `inventory` | `/inventory/notifications` |
| Sales | `sales` | `/sales/notifications` |
| Incentives | `incentive` | `/my-incentive/notifications` (4 types, written by a trigger on `incentive_order_notes`; migrations `20270903000000` (the types, applied 30 Nov 2026 18:31 IST), `100` (the trigger) and `200` (the phone-alert mute list), the last two applied 30 Nov 2026 18:47 IST after a full backup; see module 32) |
| Sample Tracking | OWN system (`sample_notifications` table, `/api/samples/notifications*`) | `/samples/notifications` |
| Meetings, Exhibition Leads, Showroom, Image Editor, Control Center announcements | none (announcements are a separate system, module 10) | - |

## 2. Status at commit 852e0493

Shipped. Newest: #306 inventory booking notifications (`20270314000000`, `20270314000100`), #284 idempotency index (`20270301000000`), #255/#162 silence rules,
#163 enrichment in one wave, #321 hnd1. `20270301000000` apply state: the #284 title says "not applied"; the writer treats the unique violation as "already announced"
so the code works either way (unverified whether applied; check `\d notifications` for `notifications_event_once_idx`).

## 3. Pages and API routes

Pages above (all render `src/components/notifications/NotificationsView.tsx` with a `category` prop and a module `Layout`).
API (`src/app/api/notifications/`): `GET /api/notifications?category=&limit=&count=1` (list or unread count), `DELETE /api/notifications` (delete all in category),
`DELETE /api/notifications/[id]`, `POST /api/notifications/mark-read` (body: exactly one of `id`, `ids`, `taskId`, `entityId`, `all`+`category`; since 2026-12-10 `entityId` ignores the category and marks every unread row of the caller about that record, because the routine Order-update types are in no inbox category and the old category path never cleared the Confirmed Orders "New update" mark),
`POST /api/notifications/delete-selected` (max `MAX_IDS` ids). Writers: `POST /api/notify-status-update`, `/api/finance/notify`, `/api/orders/[id]/notify`,
`/api/orders/submissions/notify`, `/api/samples/notify`, `/api/assets/notify` (+ `/api/assets/warranty-sweep`), `/api/objections*`,
`/api/cancel-task`, `/api/restore-task`, `/api/tasks/[id]/notify-assignment` (now writes nothing), plus SECURITY DEFINER RPCs/triggers in migrations (task review,
order handoff, document submissions, customer review events, attendance requests, inventory bookings).

## 4. Database

- `public.notifications` pre-dates migrations (not created by any file). Columns used: id, user_id, task_id (FK to tasks), entity_id (uuid, FK-free, added by
  `20260694000000`), type (enum `notification_type`), title, body, is_read, is_push_sent, is_digest, created_at, read_at, activity_log_id (FK to
  `task_activity_log(id)` ON DELETE SET NULL, added by `20261016000000`; header says "NOT APPLIED" but the FROZEN list in `participantAndOrderTotalSecurity.test.ts` records it
  APPLIED).
- **`notifications.type` is a Postgres ENUM (`notification_type`).** Adding a type needs `ALTER TYPE ... ADD VALUE` in its own migration file, applied BEFORE the code that
  names it ships (an unknown value in a `type.in.(...)` filter makes PostgREST return an error for the whole category, which the UI shows as "No notifications yet"; enum columns
  do not support `LIKE`, so `type.like.finance_%` errors, and a HEAD count swallows the error and returns 0). Migrations that add values: `20260694000000` (8 finance + 6 order),
  `20260731000000` (15 asset), `20260802000000` (11 asset/access), `20260824000000` + `20260825000000` (attendance/payroll issue raised/reviewed), `20260921000000`
  (`pi_exception_requested/approved/rejected`), `20261119000000` (`pi_revision_proposed/approved/rejected`), `20261202000000` (`order_update_status/amended/production/payment`),
  `20261206000000` (`customer_review_submitted/reapplied`), `20261229000000` (`order_operations_review_requested/decided`), `20270112000000`
  (`order_document_review_requested/decided`), `20270215000100` (`attendance_request_submitted/decided`), `20270314000000` (`inventory_booking_requested/decided`), `20270903000000` (`incentive_help_requested/answered`, `incentive_note_returned/approved`, applied 30 Nov 2026 18:31 IST; written by the trigger of `20270903000100`, applied 18:47 IST), `20270511000000` (`attendance_machine_stopped`, to active admins, written by a daily cron rather than by anybody acting).
  Base task values (not in migrations): `task_acknowledged` (generic, meaning in the title), `task_assigned`, `overdue`, `escalation`, `stale_flag`, `morning_digest`,
  `evening_digest`.
- `entity_id` is a uuid: `''` is a malformed uuid and fails the whole INSERT (22P02) for every recipient; `normalizeNotificationEntityId` in `src/lib/assets/assetNotifications.ts` is the chokepoint.
- `notifications_event_once_idx` (`20270301000000`): partial UNIQUE index on `(activity_log_id, user_id, type) WHERE activity_log_id IS NOT NULL`. The migration counts duplicate groups first and
  RAISES (deletes nothing) if any exist; creating the index blocks writes briefly (no CONCURRENTLY inside a migration transaction). `isEventAlreadyAnnounced` treats 23505 naming the index as success.
- `run_task_health_check()` (hourly pg_cron) wrote ~16k `overdue`/`escalation` rows with no dedupe until `20261015000000` removed the inserts (activity-log writes kept). Rows remain in the table, hidden by the read rule. `20270610000000` (Nov 2026) then stopped the job's "Auto-escalated" activity-log lines too (module 11): the job now writes only the stale flag, and no notification of any kind.
- Announcements deliberately live outside this table (`20270110000000` does not touch `notifications` or the enum).
- RLS idea: a client may not insert a row addressed to someone else; cross-user rows are written by service-role routes or SECURITY DEFINER functions. Immutability: enum additions are forward-only
  (Postgres cannot drop enum values).

## 5. Permissions & access

- Every list/count/mark/delete route is scoped `.eq('user_id', <subject>)` where the subject is the caller, or the previewed employee for a READ under View As.
  All four write paths refuse a declared preview (header `x-boe-view-as`) with 403 `PREVIEW_WRITE_REFUSED`. Reading someone else's feed requires an eligible active admin (`resolveViewAsSubject`).
- `canReadNotificationCategory` + `ADMIN_ONLY_CATEGORIES` (currently EMPTY array; kept so the next admin-only feed is a one-word change) is applied in every route. An invalid `category`
  returns 400 (a typo must not silently route into the task feed); absent defaults to `task`.
- `/api/notify-status-update` authorization: caller must be the task's creator or assignee (checked BEFORE the requested recipient/action are read), recipient must be the OTHER party, the
  headline is composed server-side from the stored task and `users.full_name` resolved by `auth.uid()`; failures return a bare 403 and log `{caller, taskId}` (route is not a task-id oracle).
- Module-side notify routes use the service role, resolve recipients on the server (admins by role, or holders of a permission through `users_with_module_permission(module, action)`), skip the actor, and dedupe.

## 6. Business rules

Feed selection (`src/lib/notifications.ts`, one function `getNotificationCategoryFilter` shared by list, count, mark-read, delete-all):
- `task`: structural `task_id IS NOT NULL` (NOT a title whitelist any more). All other categories: explicit `type.in.(...)` lists (`FINANCE_`, `ORDER_`, `ASSET_`, `ATTENDANCE_PAYROLL_`,
  `REVIEW_`, `INVENTORY_NOTIFICATION_TYPES`). Feeds are disjoint (a test asserts it).
- Every category also applies `.not('type','in', SYSTEM_TYPE_EXCLUSION)` = `escalation, overdue, stale_flag, morning_digest, evening_digest`. `asset_warranty_expiring` is scheduled but
  actionable and is deliberately kept (`ACTIONABLE_SCHEDULED_NOTIFICATION_TYPES`). Every writer goes through `insertUserNotifications(client, rows, {actorId})`
  (`src/lib/notificationWrites.ts`): drops system-type rows (`partitionSystemNotifications`), drops rows addressed to the actor (self-suppression), treats event-unique violation as success.
- **A new quotation request notifies its receiver (18 Nov 2026, PR #920, merged 18 Nov 2026 11:40 IST as `829b7893`, live 11:43 IST).** The assignment writer writes "Quotation request sent to you" to the person the request was sent to (the owner or Nitish), bypassing the new-task rule for quotations only; `QUOTATION_NOTICE_TITLE_FILTER` admits that exact title, so older quotation rows titled "New quotation request" stay hidden.
- Task feed silence rules (September 2026, `src/lib/notifications/taskNotificationPolicy.ts`; enforced at write AND read): (a) quotation requests are silent EXCEPT how they end (Oct 2026): the assignee completing one notifies its CREATOR, and an admin cancelling one notifies the creator (never the assignee; the creator cancelling their own request tells nobody). Quotations are identified by `tasks.task_type`, joined via
  `tasks!inner(task_type)`; (b) creator APPROVAL is silent (title suffix `approved and completed task` plus `transition_task_review` stopped inserting it in `20261212000000`);
  submitting still notifies the creator, returning/reopening still notifies the assignee; (c) REVERSED 2 Jan 2027 (owner: "Yes Alerts should be sent"): a NEW ordinary task notifies the person somebody else gave it to (`shouldNotifyTaskAssignment`; asked for by every creation screen after the task is saved, never waited for, and by the copy route);
  the 99 `task_assigned` rows from before the silent rule stay hidden: the read side keeps them out with `NEW_TASK_ALERT_FILTER` (`created_at` before 2027). `shouldNotifyTaskStatusEvent(task, action, recipientId)`: for a quotation true only for `completed` addressed to `created_by`; false for a `completed` event on a delegated task; `cancellationRecipient()` picks who `/api/cancel-task` tells (assignee, or creator for a quotation). Old rows stay in the table, hidden; they can neither fill a
  page nor hold a badge up because the exclusion is applied BEFORE paging/counting. READ SIDE OF THE QUOTATION EXCEPTION: PostgREST cannot OR a task column with a notification column (its parser rejects an embedded column inside a top-level `or`; verified on PostgREST 12), so the Task feed is TWO plain queries - ordinary tasks (as before) and quotation rows whose title matches `QUOTATION_NOTICE_TITLE_FILTER` (`*completed task`, `Task completed`, `*cancelled a task`, `Task cancelled`) - counted together, merged newest-first (`mergeNewestFirst`, each side `LIMIT n+1`) and unioned for Mark all read / Delete all. Titles are pinned to the two writers by `taskNotificationPolicy.test.ts`. Old quotation completion notices written before Sept 2026 can reappear (owner accepted). Two `or` params in one query are ANDed (verified).
- Paging: `NOTIFICATION_PAGE_SIZE = 50`, `NOTIFICATION_MAX_ROWS = 200` (each "Load older" adds 50); the list requests `limit+1` rows to compute `hasMore`; ordering `created_at desc, id desc` (id tiebreak because batch inserts share a timestamp).
  Mutations are chunked: `MUTATION_ID_CHUNK_SIZE = 200`, `MUTATION_CONCURRENCY = 4`, `VISIBLE_ID_PAGE_SIZE = 1000` (PostgREST cap), `delete-selected` capped at `MAX_IDS = 200`.
- Dedupe windows: finance and orders notify routes skip a row identical for the same recipient within 2 minutes; `/api/orders/submissions/notify` the same (2 min on entity+type); task/status events by the unique index.
- Presentation: `getNotificationMeta(n)` (`src/lib/notificationMeta.ts`) is the single place that returns heading/badge/href/actionLabel; `entity_id` carries the record id for deep links (finance
  `?request=`/`?payment=`, orders -> Order or PI Draft page, `pi_exception*` -> `/orders/drafts/<submission>`). Task rows keep the actor sentence in `title` and the task title in `body`; with
  `activity_log_id` the card can show the real comment preview and previous status; one `note_added` row serves comments, files, or both (`activityHeadings.ts`).
- Caches: list keys `['notifications', <category>]` (staleTime 30 s, gcTime 2 min), counts `['notifications','count']` (task, historic) and `['notifications','count',<category>]` (30 s); keys all come from
  `notificationKeys` in `src/lib/notificationCache.ts` (TanStack matches by prefix: invalidating `['notifications']` fans out to every list and count). Persisted last-known counts
  (`src/lib/notificationCountCache.ts`, localStorage key `boe.notif-count.v1.<userId>.<category>`, max age 7 days) seed the badge on first paint through `initialData` + `initialDataUpdatedAt`
  (the seeded value's own timestamp, so the 30 s stale rule still triggers revalidation); only version, count and time are stored, never content; cleared on sign-out/identity change.

## 7. Key components & lib files

`src/lib/notifications.ts`, `notificationMeta.ts`, `notificationWrites.ts`, `notificationAccess.ts`, `notificationPaging.ts`, `notificationCache.ts`, `notificationCountCache.ts`, `notificationMutations.ts`,
`notify.ts` (client fire-and-forget helpers), `src/lib/notifications/{taskNotificationPolicy,pageEnrichment,grouping,eventPresentation,statusEventNotice,activityLink}.ts`,
`src/lib/tasks/{assignmentNotification,assignmentNotificationWriter.server}.ts`, `src/hooks/queries/{useNotifications,useUnreadNotifications,useNotificationMutations}.ts`,
`src/components/notifications/{NotificationsView,NotificationRow,NotificationTaskGroup,NotificationListSkeleton}.tsx`, `src/components/layout/{NotificationsNavItem,IssueNotificationBell}.tsx`,
`src/lib/assets/assetNotifications.ts`.

## 8. Decisions made & why

- One shared table with type-prefix lists for modules and a structural `task_id` rule for tasks (task meaning lives in the title because all task activity shares enum type `task_acknowledged`).
- System-generated rows (cron observations nobody can act on) are suppressed at write and read; actionable scheduled reminders stay.
- Quotation requests, approvals, and new-task assignment are silent by owner decision (Sept 2026); Oct 2026: a quotation's completion and admin cancellation tell its creator (sales) only.
- Finance/Orders notifications reuse the shared table (not a dedicated one); Sample Tracking keeps its own system.
- Counts persist locally so a badge is never blank after a hard refresh; no notification content ever reaches localStorage.
- View As: a preview may read but never mutate the previewed employee's inbox.
- Notification failure must never roll back the business action (suppressed rows are no-ops; routes report their own failure).

## 8b. Orders notices written by the database (20270321000001)

Triggers on `order_activity_log`, `order_approval_events`, `order_change_requests`, `order_submissions` (deferred constraint trigger), `orders` (insert from a PI) and `order_operations_handoffs` insert notifications in the same transaction as the activity, through `order_notify_users` (never the actor, never inactive/deleted, no same type+record+person within 2 minutes) and `order_update_recipient_ids` (the configured recipients). The browser routes (`/api/orders/[id]/notify`, `/api/orders/submissions/notify`, `/api/finance/notify`) still exist; the 2-minute rule on both sides keeps them from doubling. Payment-submitted notices stay browser-sent (a database trigger at insert time would fire before a self-verified payment completes).

**PI alerts, since 20271097000000 (APPLIED 31 Dec 2026) and 20271099000000 (NOT YET APPLIED):** one trigger on `order_submission_activity` writes `pi_exception_requested / _approved / _rejected`, `pi_correction_*` and `pi_revision_proposed / _rejected`. Until then only the browser sent them, and PID-00042's never arrived. A take back asks nobody; an approver's own revision is not announced as waiting. **`pi_revision_approved` is the exception:** it names the approver's new prices, saved after the approval commits, so the approving routes send it (`tellRevisionApproved`). **Trap:** do not add it to the trigger; the 2-minute rule would then drop the message that has the prices. Open: `pi_revision_proposed` still goes to administrators only, while any `orders.approve_order` holder may decide a revised PI.

`order_submission_review_notify()` (restated in 20270328000100, APPLIED 2026-10-21) now also notifies `order_submissions.salesperson_id` on needs_changes / rejected. `pi_review_decided` is one type for both outcomes, so `getNotificationMeta` picks the badge from the title ("Changes were requested…" amber, "…was rejected" red).

**One line since 20270509000000 (owner, 2026-10-30; #519 merged c267c004, APPLIED 2026-10-30).** The decision notice only says what happened: "PID-00021 · IBC was returned to you by Nishant Soni." / "PID-00019 · Studio Arc was closed (deal lost) by Nishant Soni." (without a reference, "The PI for <client> …"); `body` is null — the approver's note is no longer copied into it (it is on the PI page). Same type, recipients and 2-minute rule. `getNotificationMeta` badges: "…was returned to you" → amber "Returned to Sales", "…was closed (deal lost)" → red "Closed: deal lost"; older titles keep "Changes requested" / "Rejected". Not an inbox preview anywhere else: the Modules For you card for a returned PI reads `my_returned_pis()` (state, not unread notices), so reading the notice does not remove the card.

## 8c. Finance cash handover notices (20270410000000 / 20270410000100)

Five types, all in `FINANCE_NOTIFICATION_TYPES` and written by the handover RPCs through `order_notify_users` (so the same no-actor / 2-minute rules): `finance_handover_requested` (to recipient), `_accepted` / `_disputed` (to giver), `_cancelled` (to both), `_reminder` (giver's Remind, and the daily sweep to both). `entity_id` is the HANDOVER; `getNotificationMeta` links every one to `/handover/<id>`, which works without Finance access. These notices are the backup: the primary surface is `HandoverBanner`, driven by `finance_handover_list`, never by unread counts.

Cash journeys (20270413000000): `receive_cash_directly` notifies the holder with `finance_handover_accepted` and `entity_id` NULL (it has no handover), so the link falls back to `/finance`; any open handover it supersedes is cancelled with `finance_handover_cancelled` to both people.

## 8d. Phone alerts - Web Push (20270425000000, APPLIED; SWITCHED ON 2026-12-30, first alert reached an Android phone the same day)

A second delivery of rows already in `notifications`; it creates no rows, adds no enum value, and changes who is notified of nothing.

- **Flow.** `AFTER INSERT` trigger `notifications_push_dispatch` (reader only, never writes a notification) skips digest/system types (and, until migration `20271108000000`, `task_assigned`), skips recipients with no device, reads Vault secrets `push_dispatch_url` + `push_dispatch_secret` (either missing = does nothing), then `net.http_post` (pg_net, async, 3 s) to `POST /api/push/dispatch` with `Authorization: Bearer <secret>` and `{notification_id}`. Every error is swallowed so a notification is never undone by its alert.
- **Route.** `src/app/api/push/dispatch/route.ts` checks the secret first (503 if `PUSH_DISPATCH_SECRET`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` or `VAPID_SUBJECT` is unset), then `dispatchPush` (`src/lib/push/dispatch.ts`): load the row, apply `shouldPushNotification` and the person's muted categories (`src/lib/push/pushPolicy.ts`), send with `web-push` to each device, delete a device the push service answers 404/410.
- **Attendance requests are the exception (owner, 2026-12-30).** `attendance_request_submitted` and `attendance_request_decided` show their own title ("Ravi wants to leave early"), and the submitted one its body (day, time, Informed or Uninformed). Never the reason, and never the admin's remark. One banner per request (`boe-attendance-<id>`), so a second does not replace the first. The title and body written in `requestsServer.ts` are therefore lock-screen text: put nothing private in them.
- **Approve and Reject on the alert (owner, 2026-12-30).** `buildPushPayload` adds `request` (the request id) to `attendance_request_submitted` only, and `public/sw.js` then draws the two buttons. Approve posts to `/api/attendance-requests/[id]/approve-from-alert`, the one attendance route that reads the sign-in COOKIE (a service worker has no token); it needs the header `x-boe-alert: 1` (a cross-site page cannot send it), can only approve, sends no `pay_effect` (the normal salary rule stays), and leaves every rule to `decideRequest`. The answer replaces the banner: Approved, Not approved yet with the reason, or "Please check this request" when no answer came. Reject opens the request with `&decide=reject`, because a reason is required. Anyone holding the unlocked phone could tap Approve; the owner was told.
- **Lock-screen text is generic per category** ("Finance update", "Order update" ...): no client name, amount or task title, because a locked phone is public. The tap opens `getNotificationMeta(row).href` (the same record as the inbox row) or the category inbox; only same-origin paths pass `safePushPath`.
- **Tables.** `push_subscriptions` (one row per device, unique `endpoint`; signing in as someone else on the same phone re-points the row) and `push_preferences.muted_categories` (check-constrained to the seven categories). RLS: select-own only; all writes go through `/api/push/subscription` (POST/DELETE) and `/api/push/preferences` (GET/PUT), service role scoped to the signed-in user, refused under View As.
- **Client.** `public/sw.js` (push, notificationclick and the Approve call only; NO fetch handler, NO cache, served `no-cache` via `next.config.ts` headers); `PhoneAlertsCard` on Account Settings (turn on/off this device, per-category mute; iPhone shows the Add to Home Screen steps first).
- **Switching on (2026-12-30).** `node scripts/setup-phone-alerts.mjs` makes the keys and writes `vercel.env` and `vault.sql` to `BOE-Development/temporary/phone-alerts`; the owner imports the first in Vercel (Production), runs the second on the database, redeploys, and deletes both. The Android status-bar mark is `public/brand/icons/badge-96.png` (the ivory symbol, transparent).
- **Owner steps to switch on, by hand.** (1) apply the migration; (2) generate a VAPID key pair and set Vercel env `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a mailto: address), `PUSH_DISPATCH_SECRET`; (3) insert the two Vault secrets (URL = the production domain + `/api/push/dispatch`; secret = the same value as `PUSH_DISPATCH_SECRET`). Never commit any value.
- **Traps.** The guard test `notificationSystemActivity.test.ts` allowlists exactly this migration for a trigger on notifications and an outbound call, and asserts it never inserts a notification. Both migration ledgers in `participantAndOrderTotalSecurity.test.ts` list it. A new notification type follows the `*_NOTIFICATION_TYPES` lists automatically; if the inbox hides it, also add it to the trigger's skip list and `shouldPushNotification`. iPhone needs iOS 16.4+ and the Home Screen app. Sample Tracking (own table) is NOT covered. Not seen on a real phone.
- **Private messages (2 Jan 2027, `20271109000000`).** Type `direct_message` is filed under Tasks by `pushPolicy.ts` alone: it alerts a phone as "New message" and opens the chat, and is in no inbox or unread count on purpose (Messages has its own).
- **A tapped alert stuck on "Loading..." (2026-12-30)** was not the alert: a sleeping BOE One window held the sign-in lock. Fixed in `src/lib/supabase/client.ts`, see module 08.
- **Tests.** `src/lib/push/push.test.ts`; `alertButtons.test.ts` runs the real `sw.js`.

## 8e. Action events register (2026-11-11, owner ask; the Orders slice is built, the rest is the to-do list)

**Why.** Operations flagged PI V1 of Order 546 and it reached the owner only as one notification and a small count link at the foot of the Orders dashboard; the salesperson was told nothing. The owner: anything that needs a decision or an action from a person must be on that person's own dashboard, "so it cannot be missed in any way". A notification is not a place to keep an obligation: it is read once and scrolls away.

**The rule (also in `02_MASTER_INSTRUCTION_SHEET.md` §3 and `04_NEW_MODULE_CHECKLIST.md` §B).** An event that waits on a named person needs ALL of: (1) ONE database read whose "who must act" is the same function the action's own door asks, never a second hand-copied rule (the models are `my_flagged_pis()` calling `can_propose_order_pi_edit()`, and `my_returned_pis()`); (2) ONE entry in `FOR_YOU_ITEMS` (`src/lib/modules/forYouCatalogue.ts`), default **Always on** when it must not be missed, with its card builder in `forYouWork.ts` and its read in `useForYouWork.ts`; (3) a row or strip on the owning module's own dashboard where that module has one; (4) a test that it LEAVES when the state changes and that a failed read is said, never "nothing waits". The For you settings only hide cards; no card is shown to someone who cannot act on it (grants, not role inheritance).

**Register, from reading the code at origin/main b0f4ff3e (not run; production apply state not checked).** "Home" = the Modules For you column, or a module dashboard card that lists the item for the person who must act.

| Event (table.status) | Who must act | Home today? |
|---|---|---|
| PI flagged by Operations (`order_operations_handoffs` `clarification_needed`) | PI creator/submitter with orders.create, or an active admin | **YES since 2026-11-11**: Orders "Needs your decision" (approver), strip on the other Orders dashboards, For you `pi_flagged_by_operations` (Always on). Before: a foot-of-page count link and one notice to the approver of that version only |
| PI lines flagged by Operations (`order_line_flags`, 20270616000000, applied 2026-11-12) | same as the row above: the flag is the same handoff state | **YES**: nothing new to register. `flag_order_lines` composes a reason ("2 lines cannot be made as quoted: 700-BE0002 Dining Chair (price too low, should be ₹7000); …") and hands it to `decide_order_operations_handoff`, so the three homes above show it, and the salesperson's notice from `order_operations_handoff_notify` (20270401000000) carries it. Comments only accept the version and reach the salesperson through the same trigger. |
| PI submitted, awaiting approval | `orders.approve_order` holders | Yes: Needs your decision; For you `pi_waiting_approval` (default Off in code; set to **Always on** in Control Center, 31 Dec 2026); "N waiting" on the Order Management tile, no setting (31 Dec 2026, module 08) |
| PI revision pending (V2+); Design Files / Client PO awaiting admin | approvers | Yes: Needs your decision |
| PI returned for changes | the PI's salesperson / creator / submitter | Yes: salesperson strip + For you `pi_returned` |
| PI draft made but not submitted (`order_submissions` `draft`) | whoever made the draft | **YES since 2026-12-08** (PR #1208 merged as `aa8a49a3`, live 8 Dec 2026 21:27 IST; no SQL): "PI drafts to finish" strip on the Orders dashboards + For you `pi_draft_unsent` (Optional, on by default). ONE read for both, `unsentDraftsQuery` (`src/lib/orders/unsentDrafts.ts`): the reader's own rows under RLS, no function. No notice and no phone alert |
| Dispatch plan shared or changed (`dispatch_plan_book.shared_version`, 20271027000000, applied 16 Dec 2026) | `orders.view_dispatch_plan` grant holders | **YES** (branch `feat/dispatch-plan`): notice `dispatch_plan_shared` (Orders feed) on Share, and For you `dispatch_plan_changed` (Optional, on by default) until they open the plan; the same function decides both (`user_holds_permission`) |
| Repair to approve, to answer, to plan or past its date (`repair_waiting()`, 20271098000000, applied 31 Dec 2026) | `repairs.approve` holders; the person asked; `repairs.edit` holders | **YES** (branch `feat/repairs`): notice `repair_notice` (Orders feed), For you `repairs` (Optional, on by default) and Repairs' own Waiting on you, all from the one read |
| PI version awaiting Operations review | the one assigned reviewer | Queue link on /orders, Operations dashboard; For you `pi_waiting_operations` (default Off) |
| Order change / cancellation request | admins | For you `order_change_request` (default Off); Orders "Needs your decision" (acting admin) |
| Payment awaiting verification | `finance.approve` (+ `view_all`; HDFC also `reconcile`) | For you `payment_request` (Optional); Finance Payment Requests, Pending tab. The notice goes to role=admin only |
| Payment sent back | the recorder | For you `payment_sent_back` (default Off); Finance Payment Requests, Needs clarification tab |
| Cash handed to you / you hold / not with the company | recipient / holder / custodian | Yes: For you (handed to you is Always on) |
| Leave and late-arrival requests | an admin other than the requester | Yes: For you `leave_late` |
| Announcement unread | named recipient | Yes: For you `announcement` |
| Unacknowledged task; quotation requests | assignee; admin | Yes: Tasks dashboard "Needs Your Attention" |
| Task submitted for approval | task creator | **No**: Assigned-By-Me "For Approval" tab only |
| Early-departure / time-out requests | admin | **No**: Attendance overview chip and list |
| Employee-record issues ("Raise Issue") | admin | **No**: correction log and the bell |
| Customer-review custom submission to verify | `customer_review_requests.verify` holder | **No**: sidebar count only; a rejected review sends no notification at all |
| Asset handover to accept; asset change requests | new custodian; `assets_access:manage` | **No**: My Assets button; requests view. Request notices go to admins only |
| Inventory booking pending | `inventory:approve` or admin | **No**: count in the Inventory layout |
| Sample dispatch approval; QR submitted | admin; `sample_tracking:dispatch` | **No** (the tile badge counts unread only); the QR notice goes to admins only |
| Sales lead not allotted; first call / follow-up due | admin or `sales:assign`; the assigned salesperson | **No**: Lead Master queue; /sales/my-day only |
| Bank credits unmatched; bank check pending; verified payment not allocated | `finance.reconcile`; `finance.allocate` | **No** for non-admins (list pages; allocation only in the admin Action Queue) |
| Pendency approvals; expenses needing details or reimbursement | order approvers; the author / `finance.reimburse` | **No**: list pages only; no notification |
| Payroll lock, credits month close, meetings follow-ups, exhibition and vendor follow-ups | admin / departments / owners | **No**; silent |

Next slices (each needs the owner's yes, one small PR each, ordered by how easily they are missed): task approval; early-departure and time-out requests with employee-record issues; customer-review verification; asset handover and requests; inventory bookings; sample approval; unallotted leads; Finance queues for non-admins. Routing gaps to re-check before acting (reported by a read-only survey, not re-verified): payment-submitted, asset-request and sample-QR notices reach admins only; a rejected review notifies nobody. Four decision-like For you items still default Off (PI waiting approval, payment sent back, Order change request, PI waiting for Operations): an administrator can switch any of them on in Control Center › For you with no code. This dossier's feed and enum lists still omit the `sales` category (six types) and `attendance_machine_stopped`.

## 8f. Major activity only: Orders and Finance (2026-11-23, PR #979 merged as `586aaf2e`, deployed 12:11 IST, no SQL)

Owner decision: the Orders and Finance inboxes show a notice only when a named person must act, is stuck until they hear back, or something went wrong. Routine progress that already has a home (dashboard queues and counts, the Order's Activity trail, the "New update" mark on Confirmed Orders) is hidden. Built as "Step 1" of an owner-approved plan; "Step 2" (stop writing the hidden types) is NOT built.

- **Two lists per module** in `src/lib/notifications.ts`. The SHOWN lists keep the old names (`FINANCE_NOTIFICATION_TYPES` 5 types, `ORDER_NOTIFICATION_TYPES` 18), so the feed, the unread count, Mark all read, Delete all and phone alerts follow them with no other change (`pushPolicy.ts` files a row by these lists and gives a type no list names no push). `FINANCE_ROUTINE_NOTIFICATION_TYPES` (8) and `ORDER_ROUTINE_NOTIFICATION_TYPES` (10) hold the hidden ones.
- **Finance shown:** clarification, rejected, handover requested / disputed / reminder. **Hidden:** submitted, resubmitted, approved_suspense, approved_linked, linked (it also carries `finance_payment_moved` and `finance_merged`), status_corrected, handover accepted / cancelled.
- **Orders shown:** converted, `order_update_status`, operations review requested / decided, `pi_exception_*` (3), `pi_revision_*` (3), document review requested / decided, `pi_correction_*` (3), `pi_review_decided`, `order_change_*` (2). **Hidden:** `order_update_amended` / `_production` / `_payment` / `_approval`, `pi_review_requested` (the dashboard queue "PI submitted for review" is the working list), and the five retired Order Request types.
- **Nothing is deleted and nothing stops being written.** Old rows of a hidden type stay in the table, hidden (the same way the September 2026 task silence works); move a type to the shown list and they return. The `order_update_*` rows (status, amended, production, payment) are the source of the "New update" mark on Confirmed Orders and of "New since your last visit" on the Order page (`orderUnreadUpdates.ts` reads the table by type, not through these lists), so they MUST keep being written. A later "stop writing hidden types" step (a gate in `order_notify_users`, early returns in the three notify routes) has to exclude them, or give that mark another source first.
- **Mark all read / Delete all reach the shown types only.** A hidden `order_update_*` row is cleared by opening the Order, not from the inbox.
- **A type is shown or hidden as a whole.** `order_update_payment` carries both "payment verified" and "held, advance below 40%"; hiding it hides both (the hold stays on the dashboards). Splitting a type needs a new enum value first.
- **UI.** `MAJOR_ONLY_NOTE` (Orders and Finance only) renders one line under the filters in `NotificationsView`, with a link to Confirmed Orders / Payment Requests, also while loading and when empty. Control Center → Order notifications (`OrderNotificationsTab.tsx`) has a note on what its four switches now decide: only a status change reaches the inbox and phone; amended, production and payment still mark the Order "New update".
- **Guard:** `src/lib/notifications/majorOnlyInbox.test.ts` pins the exact split, requires every `finance_*` / `order_*` / `pi_*` enum value any migration adds to be in the shown or the routine list, and checks the feed filter, push policy, the "New update" mark and the note. Not seen live: a signed-in look at both inboxes.

## 8g. The Modules launcher shows the counts of nine modules (2026-11-23, no SQL for this part)

- The launcher (`/modules`) now reads the unread count of EVERY category that has a feed, not only Task, Finance and Order: `sales`, `asset`, `inventory`, `review` and `attendance_payroll` join them, through the same `useUnreadCountState` hook the module sidebars use (one TanStack entry each, so a card and its sidebar cannot disagree) and the same one-request batch (`/api/notifications/counts`). Sample Tracking keeps its own endpoint. Quotations has no feed: its tile shows the number of requests WAITING for the person (`quotation_requests_count`), labelled "waiting".
- Each count is asked only for a module the person may open (Review Workflow: only when they hold `verify`, because every row of its feed is addressed to a verifier). The counts follow the display subject, so View As shows the previewed employee's numbers; the Quotations RPC is `auth.uid()`-based and is therefore not asked while previewing.
- A category's number is its UNREAD rows under the shown lists, so Orders and Finance stay small by design (section 8f). The number is notifications, NOT "waiting for your decision": the For you panel is the decision list.
- Modules with no feed (since the quiet tiles of 2026-11-23 evening their tile draws nothing and only hovers "No alerts"; before, it printed it): Marketing, Admin Control Center, Meetings, Showroom QR, Employee Records, Image Editor, Exhibition Leads, Vendors, Pricing, SEO. A new feed for one of them needs a category, a type list and an enum migration first; see dossier 08 "Big blocks and a count on every tile".

## 9. Known traps / gotchas / unfixed defects

1. **FIXED 2026-10-19 (code only): these types are now in `ORDER_NOTIFICATION_TYPES` and filed under Orders by `getNotificationMeta` (test `hiddenOrderTypes.test.ts`). Original note:** Some written types are not in any feed list. `pi_exception_requested/approved/rejected`, `pi_revision_proposed/approved/rejected` and
   `order_document_review_requested/decided` are written (by `/api/orders/submissions/notify` and by `20270112000000` triggers) and described by `getNotificationMeta`, but
   `ORDER_NOTIFICATION_TYPES` does not contain them, and the Orders feed is a strict `type.in.(...)`. Such rows would not appear in `/orders/notifications` nor in its unread badge. Check with
   `select type,count(*),count(*) filter (where not is_read) from notifications group by 1;`. Fix = add them to `ORDER_NOTIFICATION_TYPES` (code only) and update the tests that assert the list.
2. **FIXED by 20270321000000 (enum values added). Original note:** `pi_correction_requested/resolved/rejected` are inserted as `type` by `/api/orders/submissions/notify` but NO migration adds them to `notification_type`.** The
   insert would fail with an enum error unless the values were added outside migrations; the client helper `notifyPiSubmission` only returns a boolean.
3. The test titled "Orders selects exactly its own six types" now compares against the constant (12 entries); the title is stale.
4. Memory said the Task feed is title-whitelisted; the code now selects `task_id IS NOT NULL` and relies on `SYSTEM_TYPE_EXCLUSION` as the ONLY thing keeping cron rows out. Never drop that chain
   from list, count, mark-all-read or delete-all.
5. Adding a query to `pageEnrichment.ts` breaks four source-contract tests by design: `pageEnrichment.test.ts` ("select names exactly the columns", "18. query count is bounded"),
   `commentPreviewDelivery.test.tsx` "15b", `NotificationHeaderPolish.test.tsx` "17".
6. Six tests pin `/api/notify-status-update`'s source strings (module 11 trap 5).
7. Migration order matters for enum additions: the migration must be APPLIED before the code that names the value ships (merge to main = deploy). An enum label cannot be used in the transaction that adds it.
8. `activity_log_id` unique index will RAISE if duplicates exist; the migration will not delete anyone's notices.
9. Admin recipients: with effectively one active admin, events addressed to "admins" produce nothing when that admin is the actor (actor exclusion wins) - looks like a bug while testing.
10. `entity_id: ''` fails the whole batch (22P02).
11. `notifications.task_id` is a real FK to tasks; module rows leave it null (use `entity_id`). The `task` category uses `task_id` to decide membership - a module row must never set `task_id`.
12. First-visit gap on `/notifications` was one slow 12 KB JS chunk (4.78 s on a protected preview), not reproduced on production (memory).
13. Enrichment embeds people through foreign keys (`assignee:assigned_to(full_name)`, `creator:created_by(full_name)`, `actor:actor_id(full_name)`) - merged (#163, verified in `pageEnrichment.ts`); memory still calls #163 OPEN.
14. Persisted counts are keyed by user id and category; never persist content.
15. **SUPERSEDED 2026-11-12: task pages are not warmed at all** (module 08 trap 14, owner's "load on click"); `warmTask`, `onWarmTask` and `notificationsIntentPrefetch.test.ts` are gone, the title link stays `prefetch={false}`. History: **Task pages were warmed on INTENT only (2026-10-21).** The load-time `router.prefetch` of the first twelve tasks (and the `<Link>` viewport prefetch on each card title) is gone: each warm-up brought the Task page stylesheet, which Chrome preloaded and `/notifications` never applied ("preloaded but not used"), and it added up to 3 RSC requests per task. `NotificationsView` owns `warmTask`; `NotificationTaskGroup` takes an optional `onWarmTask` and calls it on pointer-enter/focus/touch-start of the title link (`prefetch={false}`). The card must not call `prefetch(` itself (`interactionCost.test.ts` matches `/fetch(/`). Guard: `src/lib/notifications/notificationsIntentPrefetch.test.ts`. The reported 5-6 s hang was NOT reproduced on production (about 1 s warm); whether this removes it on slow connections is unmeasured.

16. **A new Finance / Orders notification type must be decided** (2026-11-23): add it to the shown or the routine list in `src/lib/notifications.ts`, or `majorOnlyInbox.test.ts` fails. A type in neither list is written but shown nowhere and never pushed (see §8f). Do not stop writing the `order_update_*` types: the "New update" mark reads them.

## 10. Tests that guard it

`src/lib/notification*.test.ts` (Cache, CountCache, BulkPartialFailure, Mutations, SelfNotify, SystemActivity, `notificationsPagePerformance`), `src/lib/attendancePayrollNotifications.test.ts`,
`src/lib/notifications/*.test.ts` (21 files: `taskNotificationPolicy` via `taskFeedExclusion`, `taskGroupScope`, `eventIdempotency`, `newTaskAcknowledgmentFlow`, `notifyStatusUpdateAuthority`,
`notificationsRouteWaterfall`, `pageEnrichment`, `grouping`, `groupMutations`, `driftGuardCatalogue`, `activityLinkMigration`, `systemActivityLabels`, `interactionCost`, `commentPreviewDelivery.test.tsx`),
`src/app/api/notifications/routeBehaviour.test.ts` (a `task_assigned` row is visible only when written in 2027 or later), `src/lib/sampleNotificationDeletes.test.ts`,
`src/lib/tasks/{copyTaskNotification,assignmentWriteAuthority,taskAssignmentRegression}.test.ts`. Run `npx tsx --test src/lib/notification*.test.ts src/lib/notifications/*.test.ts`.

## 11. Open items / next planned work

- Resolve trap 1 and trap 2 (feed lists and the missing enum values) after checking production data.
- First-load latency of `/notifications` (3.08 s server stages measured on a preview before hnd1; post-hnd1 numbers 0.53-0.63 s from #321).
- Production effect of the merged FK-embed enrichment (#163) was never measured (memory).

## 12. Recheck before changing this module

Read: `src/lib/notifications.ts` (header comments), `src/lib/notificationWrites.ts`, `src/lib/notifications/taskNotificationPolicy.ts`, `src/app/api/notifications/route.ts`, `src/lib/notificationMeta.ts`,
`20260694000000`, `20261016000000`, `20270301000000`, and the migration that adds your type. Queries (read-only): `select enum_range(null::notification_type);`, `select type,count(*) from notifications group by 1 order by 2 desc;`,
`select indexname from pg_indexes where tablename='notifications';`. To add a type: migration (alone, applied first) -> add to the right `*_NOTIFICATION_TYPES` list -> `getNotificationMeta` badge/href -> writer route/RPC ->
update the exact-list tests. Run the notification tests, `tsc`, lint.

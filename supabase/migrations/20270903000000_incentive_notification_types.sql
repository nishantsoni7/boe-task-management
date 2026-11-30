-- Sales Incentives, piece 3c-B (1 of 3): the notification types.
--
--   incentive_help_requested   a salesperson sent a note naming a senior as the helper. Addressed to that senior.
--   incentive_help_answered    the senior confirmed or declined. Addressed to the salesperson.
--   incentive_note_returned    the approver sent a note back. Addressed to the salesperson, with the approver's words.
--   incentive_note_approved    the approver approved a note. Addressed to the salesperson.
--
-- Postgres cannot use a new enum value in the transaction that adds it, so the values live alone in this migration; the
-- trigger that writes them is 20270903000100.
--
-- APPLY THIS BEFORE DEPLOYING THE CODE. INCENTIVE_NOTIFICATION_TYPES (src/lib/notifications.ts) names all four, and the
-- category filter is `type.in.(...)`: PostgREST rejects the whole filter when one value is missing from the enum, so the
-- wrong order stops the Incentives inbox loading (same contract as 20270314000000 and 20270526000000).
--
-- Purely additive. `ADD VALUE IF NOT EXISTS` is idempotent and no value is used inside this migration. Nothing is
-- notified until 20270903000100 is applied.
--
-- Rollback: enum values cannot be dropped in place; leaving them is harmless.

ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_help_requested';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_help_answered';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_note_returned';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_note_approved';

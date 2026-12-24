-- Incentives, final offers (1 of 2): the two notification types.
--
--   incentive_offer_ready      the owner locked a final offer. Addressed to the person it is for.
--   incentive_offer_accepted   that person accepted it. Addressed to the owner who locked it.
--
-- Postgres cannot use a new enum value in the transaction that adds it, so the values live alone here; the doors that
-- write them are in 20271060000000. APPLY BEFORE DEPLOYING THE CODE: INCENTIVE_NOTIFICATION_TYPES names both, and
-- PostgREST rejects the whole `type.in.(...)` filter when one value is missing from the enum.
--
-- Purely additive. Rollback: enum values cannot be dropped in place; leaving them is harmless.

ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_offer_ready';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'incentive_offer_accepted';

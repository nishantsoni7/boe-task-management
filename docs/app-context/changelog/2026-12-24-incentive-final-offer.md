# 24 Dec 2026: Final offers, lock, accept and history

- The owner can lock a person's Salary and Incentive page as their final offer. A locked version is a full copy and can never be edited or deleted; a change means a new version.
- The person gets a notification and a card on Modules, reads the offer, ticks, types their name and accepts. The owner is told.
- Both see the history: every version, who locked and accepted it, when, and what changed. The PDF carries it too.
- A page can hold a list of agreed terms, a highlight, and the owner's words above the accept box.
- Database: `20271059000000` (two notification types) and `20271060000000` (one closed table, five new functions for signed-in people, `incentive_my_offer` and `for_you_bundle` re-created). Pages already shared are copied in as the first entry of the history. Both must be applied before the deploy.
- Rollback: revert the pull request; the migration's header lists the SQL. Dossier 32, section 13.2.

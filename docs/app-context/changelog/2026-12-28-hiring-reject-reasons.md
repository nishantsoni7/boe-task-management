# 2026-12-28 · Hiring: reject reasons

- **Owner:** wants "Age limit", "Over experienced", "Too little experience" and "Wrong location" as reasons, and to see why each person was rejected. The last two already existed.
- **Cause of "the reason is not visible":** the typed note was saved, but the candidate list showed only "Not suitable: Other"; it was on the candidate page and History only.
- **Change (`20271081000000_hiring_reject_reasons.sql`):** reasons `age_limit` and `over_experienced`; list rows carry `stage_note`, shown as "Why: ..." on a Not suitable row (and on the opening page's rows); old `other` rejections whose note is age, too much experience, other city or state, or fresher are re-filed. Notes and history unchanged.
- **Checked:** PGlite 68, `hiring.test.ts` and the migration-list suite (92), live rehearsal inside BEGIN…ROLLBACK (39 re-filed, 12 left under Other). Screens not seen signed in. Apply the migration before merging.

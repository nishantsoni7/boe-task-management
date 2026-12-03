# 2026-12-03 — Follow-ups: a private list of things to raise with people (migration 20270909000000, NOT APPLIED)

- **Why.** Owner, 3 Dec 2026: a place to note what to follow up with whom in the factory, with what was said last time, easy and fun on desktop and phone. Mockup version 2 approved the same day; access "only me".
- **What.** `/tasks/follow-ups`: a box per person, most open points first; talk mode (one point at a time); hide for N days; move by drag or button; done, delete with Undo; "Add to follow-up" on Task Detail and the task preview drawer; sidebar and phone More entries.
- **Database.** New action `task_management.use_follow_ups` (protected, explicit grant only, granted to the owner account) and tables `follow_up_people`, `follow_up_items`, `follow_up_notes`, each readable and writable only by its owner. No existing table, function or row changes.
- **Rollout.** Apply the migration first, then merge. Without it the entry does not appear.
- **Rollback.** Revert the code; the migration header lists the drops.
- **Tests.** `src/lib/followUps/followUps.test.ts`; rehearsed on production in a rolled-back transaction (owner sees own rows, another admin sees none and cannot insert; no residue).
- **Not checked.** The screen has not been seen signed in, in a browser or on a phone; drag and swipe not tried.

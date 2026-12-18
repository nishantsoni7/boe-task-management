# Hiring, piece 2: stages and sorting (18 Dec 2026)

- **What.** Every candidate now has a stage: New, Screening, Shortlisted, Interview, Offer, Joined, or one of three exits: Talent pool, Not suitable (one of 9 reasons is required; "Other" needs a few words), Withdrew / no reply. Any stage can move to any other, so the pool feeds the next vacancy. Nothing is deleted: a rejection stays searchable.
- **Screens.** A row of stages with counts on the Resume Bank; a stage tag on every card; while New is chosen, each card has Shortlist, Pool and Not suitable buttons for sorting on a phone. The candidate page has a Stage section with "Move to". Every move is a history line.
- **24 months.** People not joined with nothing on their record for 24 months appear under "No activity for 24 months" (owner's answer, 18 Dec). Listing only; nothing is archived or deleted.
- **Access.** Moving a person needs Contributor (`edit`); Viewers see stages.
- **Database.** Migration `20271035000000_hiring_stages.sql`: five columns on `hiring_candidates` (everyone starts at New), the event kind `stage`, `set_hiring_stage`, and `hiring_candidate_list` replaced with the stage filter and counts. Only Hiring is touched. Rehearsed on the live database in a rolled-back transaction (zero residue), then applied by the owner on 18 Dec 2026 (checked 19:01 IST).
- **Numbering.** The plan doc lists stages as piece 3; the owner chose them next. The apply page and intake (the doc's piece 2) are still open.

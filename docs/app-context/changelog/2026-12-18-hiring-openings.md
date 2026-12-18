# Hiring, piece 3: openings (18 Dec 2026)

- **What.** Openings (vacancies) at `/hiring/openings`. A Manager opens one for a role: seats, urgent or not, a salary range, up to five must-haves, a fill-by date and notes; and puts it on hold or closes it. Each opening shows how many people are on it at each step (Applied, Shortlisted, Interview, Offer, Joined).
- **Opening page.** The people put forward, grouped by stage, with "Take off this opening"; and **From your pool**: everyone already in the bank with that role who is not on it (except those who joined), each with "Put forward". A closed opening takes nobody new.
- **Today strip** on the Openings page: new today by source, waiting in New, in screening, shortlisted.
- **Screening call** on the candidate page: expected salary, notice period, furniture experience, will they relocate (yes / no / maybe), why they are leaving. The history names the answers changed, never the salary.
- **Candidate page** also lists the openings the person is on, and puts them forward for another.
- **Access.** Opening and closing: Manager. Putting people forward and the screening call: Contributor. Viewers see all of it.
- **Database.** Migration `20271036000000_hiring_openings.sql`: two new tables, two new columns on `hiring_candidates`, three event kinds, three functions, `hiring_candidate_list` replaced (opening filters). Only Hiring is touched. Rehearsed on the live database in a rolled-back transaction (zero residue), then applied by the owner on 18 Dec 2026 (checked 19:26 IST).
- **Not in this piece.** Interviews, scorecards and "who interviews" (piece 4); changing the screening questions in Settings.

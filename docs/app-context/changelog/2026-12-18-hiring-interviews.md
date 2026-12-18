# Hiring, piece 4a: interviews and scorecards (18 Dec 2026)

- **What.** The candidate page gains **Interviews**: book a round (phone round, first meeting, trade test, design task, owner round) with a date and time, a place and an address or link, an optional opening, notes and one to five interviewers. **Send invite** opens WhatsApp with the message ready; **Came / Did not come / Cancel** record what happened; **Change or move** reschedules.
- **Interviewers need no Hiring access.** A department head on a round sees that person, their resume and the round at **My Interviews** (`/my-interviews`), and nothing else in the bank. Jasvi sends them the link with **Copy link for interviewers**.
- **Scorecards.** Skill, experience fit, communication, attitude, will they stay (1 to 5 each), salary fit, decision (strong yes to no) and remarks. A panel member cannot see the other cards until they submit their own. The history says a card came in, never what it says.
- **My private remarks** on each candidate: only the writer can read them.
- **Overdue scorecards** (24 hours after a round) show on the Openings page with who still owes one.
- Booking moves a person in New, Screening or Shortlisted to Interview.
- **Database.** Migration `20271037000000_hiring_interviews.sql`: four new Hiring tables closed to the browser, one history kind, Hiring functions, and the resume read rule widened to a round's interviewers. Only Hiring is touched. Rehearsed on the live database in a rolled-back transaction (zero residue), then applied by the owner on 18 Dec 2026 (checked 20:25 IST).
- **Not in this piece (4b).** Offer and joining, Make staff, a For you item and the alert one hour before.

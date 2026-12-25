# 2026-12-25 — Follow-ups: move between points in Talk mode

Owner request, plan approved 25 Dec 2026 ("Yes, build it"). Branch `feat/follow-ups-talk-navigation`. No SQL.

- Next and Previous arrows on the screen, and the ← → keys. Moving saves nothing. Inside a typed note the keys move the cursor.
- A numbered list of all the points: beside the card on a computer, behind "All points" on a phone. Answered points have a tick; a point with an unsaved note says so.
- One progress bar with "3 of 12 answered" replaces the row of small pieces.
- A typed note stays with its point when you move away. Closing with unsaved notes asks first (before, they were dropped silently).
- After an answer: the next unanswered point, then the skipped ones. The finish screen comes when all are answered. Answered points can be read, not answered again.

Checks: `TalkMode.dom.test.tsx` (6 tests); seen in a browser with 40 sample points at 1514 px and 375 px.

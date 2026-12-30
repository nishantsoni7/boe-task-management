# 2026-12-30: The phone version, and Approve / Reject on the alert (branch `feat/phone-version`)

Owner: "mobile is just for glancing". Mockup approved ("Build the phone version").

- **/phone:** Home, Attendance, Tasks, Money, Orders and one attendance request. A phone browser is sent there from `/`,
  `/modules` and `/attendance/requests?request=`. Everybody gets it and sees only what they already may. "Open the full
  version" switches it off on that phone; Modules then offers the way back. The desktop pages are not changed.
- **One request per screen** (`GET /api/phone/[screen]`), and the screens share one small page, so changing screen loads
  no page. After 20 seconds without an answer a screen says so and offers Try again.
- **The alert** for an attendance request has Approve and Reject. Approve gives permission only (the normal salary rule
  stays) and does not open the app; Reject opens the reasons.
- **Measured** on a simulated phone (4x slower processor, 100 ms, 8 Mbps, sample data): first content in about 1 to
  2.7 s (Home is the slowest), before 2.9 to 4.4 s; 243 KB of code, before 292 to 454 KB; changing screen about 0.4 s. Real data was not measured.
- **Left out on purpose** (all in the full version): every other module, cash handover history, scores, votes, revising a
  decision already made.
- No migration. Rollback: revert the pull request; phones then open Modules as before.
- Not seen on a real phone or with live data when this was written.

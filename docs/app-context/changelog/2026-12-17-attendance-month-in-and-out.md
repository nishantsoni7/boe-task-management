# Attendance Month: In and out times, plain and crisp (17 Dec 2026)

- **What.** Owner, on the Month register: "Need in an out in attendance. Also the font is not neat and clear. The text in some places is coming out of the background box." A mockup was shown and approved, then made a little smaller on request.
- **In and out is the default view** (the switch reads "In and out | Codes"; `&view=codes` keeps the codes, an old `&view=times` link still opens In and out). Each day shows the time in over the time out, 24-hour IST with two-digit hours (`09:29`). Hours worked moved to the day's box and the Excel cell (`10:13-18:20 7h20`).
- **Plain text, colour only where a day needs a look.** No coloured boxes and no ▲: amber for a late in time, an early or half-day out time, or a missing punch (`—`); green `now` for someone still in; red `A`; LV, H and `?` grey. The Codes view uses the same rule (coloured letters, no boxes). Every day still says what it is in its spoken label (`in 10:51, out 18:42, 6h51`), so colour is never the only sign.
- **Why the text looked fuzzy.** The cells asked for weight 700 from Inter, which the app loads only from 400 to 600, so the browser faked the bold. Every weight in `month.module.css` that uses Inter is now 400-600.
- **Also.** Sundays are a plain thin column (no stripes); today is a dark date chip; the legend is one line of text. Today's "last 7 working days" row uses the same cells.
- **Not changed.** The data, the routes, the counts and the score, access. No SQL.
- **Tests.** `monthRegister.render.test.tsx` (in and out, which side is marked, the spoken words, In and out as default, Codes still works); `phoneAttendancePayroll.render.test.tsx` passes unchanged.
- **Dossier.** `modules/03-attendance.md` section 13.

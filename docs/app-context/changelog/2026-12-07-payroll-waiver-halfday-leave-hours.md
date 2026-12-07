# 2026-12-07 — Payroll: a waiver means "on time", half-day holiday limits from the owed hours, leave covers part of late hours

Owner: after looking at one employee's November (full attendance, no leave taken, about 22 late hours).

Three rules in the payroll engine, no SQL, no new setting, no permission change.

1. **A waived early exit or late arrival means the day is judged as if the person was on time**, not only that the charge line disappears. The adjusted time feeds the classifier only; the day still shows the real punches. On a half-day holiday "office end" is the end of the working half. Before this, a 10:19-16:06 day with the early exit waived stayed a half day (4h47 after lunch is under the 5 h a present day needs).
2. **On a half-day holiday the presence limits come from the hours the working half owes** (morning 10:00-13:00 = 3 h, afternoon 14:00-18:30 = 4.5 h): all of it is full, HALF of it is present (with the usual late/early charges), less than half is a half day. The old limits were a full day's halved (2.5 h of a 3 h morning), so arriving after 10:30 cost a whole half day. The half-day charge itself is unchanged (half a day).
3. **The month's paid leave covers up to one leave's hours (8.5 h) of late / early / missing-punch / short-hours lines, the earliest by date first**, and part of the line that straddles the end (charged for what is left, shown as "Part covered by company paid leave"). It used to be all-or-nothing: over 8.5 h in total, nothing was covered and the leave was lost. The order of the stages is unchanged: an absent day, two half days, a part-leave on an absent day, then hours.

Effect on real data: the engine of the previous main and the new one were run on every generated or locked month from the live data (read-only, 51 employee-months). Only one total moves: that employee's November, ₹5,473 -> ₹3,854. The old engine matched the stored total for 49 of the 51 (two others differ before and after this change alike). Months already generated change only if they are generated again; locked months cannot be.

Touches: `engine.ts` (`punchesAsIfWaivedWereOnTime`, `applyLeaveAbsorption` stage 3, `buildFinalDeductionLines`, `partlyWaivedHourlyByPaidLeave`), `halfDayHoliday.ts` (`buildHalfWindowSettings`), `types.ts` (`LeaveState.hourly_hours_covered`), `deductionExplanation.ts` (part-covered wording for hourly lines), the correction screen hint, the Payroll Rules hint and the "How Payroll Works" paid-leave line.

Tests: `engine.leaveCoversHours.test.ts` (new, 24 tests; 13 fail on the previous engine); `halfDayHoliday.test.ts`, `halfDayHolidayEngine.test.ts` and `engine.corrections.test.ts` updated where they pinned the old numbers.

Not changed, for the owner to decide later: the half-day CHARGE on a half-day holiday (still half a day, more than the pay for a 3 h morning); with exactly one half day and a full leave, the leave goes to the hours and the half day is charged.

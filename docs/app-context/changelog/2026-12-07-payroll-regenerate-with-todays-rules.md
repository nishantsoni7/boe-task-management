# 2026-12-07 — Payroll Runs: "Regenerate with today's rules"

Owner: a month keeps the Payroll Rules it was first generated under, so changing a rule (he lowered "Present (short hours) needs" himself) did not reach November.

A generated month's row now has a second regenerate icon, admin only: **Regenerate with today's rules**. It asks first, then regenerates every employee under the rules saved today and re-pins them to the month (the route already supported this as `recalculate_with_current_settings`; there was no button). Plain **Regenerate Payroll** is unchanged and keeps the month's own rules. Locked months are unchanged: Unlock first.

No SQL, no permission change. Touches: `periodActions.ts` (new action `regenerate_today`), `PayrollRowActions.tsx` (icon, desktop + phone menu), `page.tsx` (confirm + request). Tests: `periodActions.test.ts`.

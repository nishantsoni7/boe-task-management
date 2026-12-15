# 2026-12-15 — Edit PI: every save records how long each step took

Owner, from a screenshot of PID-00036 (Isprout) stuck on "Sending…": "Edit PI save takes very long".

No SQL. No data changes. Nothing the person sees changes.

- What was checked first: the live database's query timings (`pg_stat_statements`, counting since 23 Nov 2026). Every database step of a PI save averages under 0.05 s and never went over 0.11 s, so the database is not the slow part. The server runs in Mumbai (`bom1`), the same region as the database.
- What this adds: `/api/orders/pi-edits` times each step and logs one line, `[orders/pi-edits] timing {"cold":…,"status":…,"sign_in":…,"read_request":…,"read_pi":…,"costs":…,"lock":…,"products":…,"terms":…,"unlock":…,"total":…}`, and sends the same as a `Server-Timing` header. `cold: true` marks the first save a fresh server copy has handled. The editor (`PiEditor.tsx`) logs `[Edit PI] save took <ms> ms; server: …` in the browser console, so the whole wait can be set against the server's share.
- Next: after the next slow save, read the Vercel runtime log for `[orders/pi-edits] timing`. If `total` is small but the wait was long, the time is spent before the route runs (server start-up) or on the way. Remove the timing once the cause is fixed.
- Dossier 01, section 3 (the `pi-edits` row).

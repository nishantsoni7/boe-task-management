# 2026-12-10 — The old Tokyo database is deleted

Docs only. No code, no SQL.

- On 9 Dec 2026, about 23:40 IST, the old Supabase project `boe-task-management` (Tokyo, ref `albnsrohngkljfsrrrhf`, frozen read-only since the move to Mumbai on 29 Nov) was deleted on the owner's yes. Its charge of about $0.32 a day stops.
- First, a second final backup was taken and checked (identical to the 3 Dec one: 281 tables equal to the cutover counts, restore rehearsal the same), and the whole final-backup folder was copied to Google Drive and hash-checked.
- Afterwards, checked: nothing in the code, env files, CLI links, CI or Vercel points at Tokyo; the live app talks only to Mumbai; Mumbai's migrations equal main's. The nightly backup that night had lost the internet at 21:31; a hand run at 00:05 passed every required layer.
- Docs: `01_APP_CONTEXT.md` (Data row) and `03_BACKUP_AND_RECOVERY.md` (row 11 and new section 5.6, where the final copies are). The two env files holding Tokyo's keys were deleted.
- Still the owner's: delete the old Resend SMTP key that Tokyo used; check the 11 Dec Supabase invoice.

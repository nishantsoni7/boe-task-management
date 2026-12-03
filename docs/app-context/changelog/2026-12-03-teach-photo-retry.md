# 2026-12-03 — Teach my price: the line photo is downloaded again by itself (no SQL)

- **Why.** Owner, 3 Dec 2026, with a screenshot of the panel on QT-P-01024 (Bench -1): the photo box was empty and the panel said the quotation line photo could not be copied. "In this the photo should automatically come."
- **Finding.** The copy works when repeated on the same line (checked in Chrome the same day). Nothing in the app or in storage blocks the download. The cause of the one failure is not proven; a dropped connection is the likely one. The panel asked for the picture once and gave up.
- **What.** `fetchPhoto` in `src/lib/pricing/training/prefill.ts` tries up to three times, 1 s and then 2 s apart, and does not ask again for a picture that is not there (4xx). `TrainingCase.tsx` uses it. The message is the same and shows only after the third failure.
- **Tests.** `src/lib/pricing/training/teach.test.ts`.
- **Not checked.** The retry itself was not seen in a browser. Nothing is shown while it retries (about 3 s at most).

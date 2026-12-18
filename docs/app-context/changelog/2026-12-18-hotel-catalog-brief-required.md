# Hotel Catalog: every collection gets its own range (18 Dec 2026)

- **What.** Owner: Fern, Cabana and Atelier showed almost the same pieces, with only the wood and fabric changed. "No two collections should have the same product range."
- **Cause.** Seven collections made from 12 Dec on (Arabica, Loom, Veranda, Breeze, Atelier, Cabana, Fern) had no design brief. The brief was an optional button; without it every piece got the one plain standard design.
- **The brief is now required.** No bed and no piece is pictured without it. When a collection has none, the page writes it first by itself (two to four minutes), then makes the picture. The server refuses the picture otherwise, before any credit is taken.
- **The writer compares properly.** It reads the whole brief of every other collection (it used to see only the first third of each), and checks every piece against the same piece elsewhere.
- **Internet research.** Before writing, the writer searches the web (up to 4 searches) for what hotels put with a bed of this style. The brief ends with a plain `RESEARCH:` line saying what it found. If the AI account has web search switched off, the brief is still written, without it.
- **Not changed.** Pictures already made, locks, room pictures, "Change this", the PDF. No SQL.
- **Not verified live.** The new writer was not run before the merge: the AI key on the development PC is refused. The first press on the live site is the test.
- **Owner's decision, still open.** The seven collections keep their plain pictures until their briefs are written (no picture credits) and their pieces made again (2 credits each).
- **Tests.** `hotelCatalog.test.ts`, 102 pass with the three other catalog files.
- **Dossier.** `modules/21-image-editor.md` section 23.

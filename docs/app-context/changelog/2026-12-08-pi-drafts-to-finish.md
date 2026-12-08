# 2026-12-08 — A PI draft that was never sent now reminds its maker

Third release, first half, of "a lead marked Converted makes its PI draft". Releases 1 and 2 take the salesperson from the lead to the PI draft and show the four next steps there. This one makes sure a draft is not forgotten half-way.

**What the salesperson sees**

- **Orders dashboard:** a strip "2 PI drafts to finish". One line per draft: the reference, the client, "Not submitted yet", how long ago it was made, and Open PI. The oldest five are listed; a link opens PI Drafts for the rest. The age turns red from the third day.
- **For you (the Modules page):** a card "PI draft to finish" for each such draft, with the client, the reference and the next step, and an "Open PI draft" button. It is marked urgent from the third day.

**Phone fix in the same change:** on a phone, a strip placed above the Orders dashboard was drawn below it. This affected the "flagged by Operations" strip since 11 Nov 2026 and would have affected the new strip. Both now stay at the top (one CSS rule, `src/app/globals.css`).

Both leave by themselves when the PI is submitted or deleted. Both open the PI draft page, where the four next steps say what to do.

**Rules**

- A draft shows for the person who MADE it. A draft made by somebody else for a salesperson shows for its maker.
- The For you card is on by default for everyone with Order Management. Each person can turn it off under For you settings, and an administrator can set it Off or Always on in Control Center › For you.
- Drafts made before this release count too. An old draft nobody needs keeps showing until it is submitted or deleted.
- No notification and no phone alert is sent, and management is not told about another person's unsent draft.
- Nothing shows while previewing another person (View As).

**Technical**

- No database change. One read, `unsentDraftsQuery` (`src/lib/orders/unsentDrafts.ts`), under the reader's own access; the strip (`UnsentDraftsStrip`) and the For you card (`pi_draft_unsent`) both call it.
- Tests: `src/lib/orders/unsentDrafts.test.tsx`.
- Not seen signed in.

**Still to come, each on the owner's go-ahead:** the progress trail on the lead, the quotation and the Converted list (one read-only database function, its own pull request); then the back-out path.

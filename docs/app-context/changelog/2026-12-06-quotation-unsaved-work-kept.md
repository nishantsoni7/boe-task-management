# 2026-12-06 — Quotations: unsaved work is kept and comes back

The owner had priced about 60% of a quotation when the browser's Back button was pressed by mistake; every price typed since the last Save was gone. The page asked "Leave without saving?" only for the app's own links and its Back arrow, never for the browser's Back button, a mouse back button or a swipe.

Now everything typed on a quotation (client details, areas, products, prices, terms) is kept in the browser while it is typed: about half a second after typing pauses, and once more when the page goes away. Opening the quotation again on the same computer and browser puts it back on screen with "Your unsaved work from 6 Dec, 3:42 pm is back on screen. Press Save to keep it." and a **Discard it** button. Save clears the kept copy.

- **Save is still what everybody else sees.** The kept copy never leaves the computer; the client link, the PDF, the other person and another device show the last Save. The header still says "Unsaved changes" until Save is pressed.
- **Saved again in between.** If the quotation was saved after the kept copy was typed (by somebody else, or in another tab), the copy is not put back by itself: a message offers **Bring it back** and says that saving it replaces what was saved since.
- **One copy per person and per quotation**, so a shared computer never hands one person's typing to another. A quotation that cannot be changed (confirmed, lost, archived, or not yours to edit) takes no copy.
- **Touchpad swipe.** The sideways swipe on a laptop touchpad, which takes the browser Back, is switched off on the quotation page while there is unsaved work (Chrome and Edge). It works again once the quotation is saved. If a browser ignores the rule, the kept copy still brings the work back.
- **Also fixed:** what was typed while a Save was still on its way was marked as saved and then replaced by the server's copy. It now stays on screen as unsaved.

Why not a save to the database every few seconds: a save replaces every product line (the boxes being typed in would be redrawn), is refused while any product is half typed (no name, no quantity), and writes a History line each time. That needs a database change and is a separate decision.

Files: `src/lib/quotations/localDraft.ts` (new), `src/components/quotations/BuilderScreen.tsx`. Tests: `src/lib/quotations/localDraft.test.ts` (11). Not tried in a browser or on a touchpad.

No migration.

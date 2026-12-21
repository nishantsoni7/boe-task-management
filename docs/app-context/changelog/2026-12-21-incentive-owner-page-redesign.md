# 2026-12-21 — Incentives: the owner's structure page redesigned, with "Adjust figures"

Owner request, 21 Dec 2026: the first structure pages were hard to read; he approved a mock-up of a new page, asked for a panel to change its figures and see the whole page recalculate, and chose to save the adjusted figures as the page's new standard. Branch `feat/incentive-owner-page`. One migration, `20271045000000_incentive_owner_figures.sql` (structure only; APPLIED 21 Dec 2026 16:15 IST on the owner's yes, after a full backup). No figure, rate, target or person's name is in the repository; the new page content is loaded from the private file outside git, after the owner's yes.

## What changed

- **The page** (`StructureBody.tsx`, `ownerPage.module.css`, model in `src/lib/incentive/senior/page.ts`): a header with the key facts, an optional typical year with what the gain is made of, "What changes" (today against new), "How it works" in four steps with a worked example, the caps by band and what one order earns by size, the sample months as rows that open into the order-by-order workings, the ways to earn more, what is expected, how the pods work together (who steps in for a client, in order, then the rules), and where the role can lead. Every block after the header is optional in the stored content. A page without pay shows the incentive only; a page that does not compare shows the new structure alone. Text may use placeholders filled from the current figures (`tokens.ts`); an unknown placeholder is refused. Prints on its own (months opened, menu and panel hidden).
- **"Adjust figures"** (`FiguresPanel.tsx`, `figures.ts`): a side panel (a bottom sheet on a phone) with the page's figures in groups. Every change recalculates the whole page through the same `calculateSenior`. Each field and the set as a whole are checked; Save stays off while anything is wrong. "Reset to saved" goes back.
- **Saving** (migration `20271045000000`): columns `figures` and `figures_updated_at` on `incentive_owner_docs`, and one owner-only write door `incentive_owner_figures_save` (owner lock first, structure pages only, known keys only, whole non-negative numbers, a size limit, a stale check so a second window cannot overwrite silently). `incentive_owner_doc_read` returns the two columns. The table stays closed to clients. Route `POST /api/incentives/owner/docs/[key]/figures` (View As refused, 409 stale, 400 bad, the same 404 for a refused caller and a missing page). The private loader never touches the saved figures.
- `ofRate` is exported from `calculate.ts` (no behaviour change). The fictional example set gains a full example page, `EXAMPLE_PAGE`.

## Checks

- `page.test.ts` (new, fictional set, worked by hand), `ownerTools.test.ts` (the door, the route, View As, no figure in the new files), `structure.test.ts`, `senior.test.ts`, `participantAndOrderTotalSecurity.test.ts` (the new migration in both lists): all pass. Type check and lint clean.
- The migration was rehearsed on the live schema in a rolled-back transaction (`supabase/tests/incentives_owner_figures_rehearsal_footer.sql`): REHEARSAL OK, nothing left behind.
- The private check outside git compared the new page model on the real content with the owner's own figures and calculator page: all match.
- Checked in a browser on a local server (no production data) at 1514 px and 390 px, with the panel open and figures changed, and printed to PDF.

## Steps (each on the owner's yes)

1. Apply `20271045000000`: done 21 Dec 16:15 IST, before the merge.
2. After the merge, load the new page content from the private file.

Until step 2 the live pages keep their old content, drawn by the new layout (incentive only, no optional blocks).

# 2026-12-09 — Gallery view on the PI products, and a picture strip in the viewer

Release 2 of customization pictures. Release 1 (adding pictures in Edit PI) is a separate change, #1217.

**What changed**

- The PI Draft page and the Confirmed Order page have a **List | Gallery** switch in the Products card (Product details tab).
- **Gallery** shows each product by its pictures: the product photo large, then every customization picture beside it, each labelled "Customization 1, 2…". A product with none says so. A picture that could not be loaded shows "Picture unavailable", never another product's picture. On a phone the tiles are two across.
- Clicking any picture opens the existing full-size viewer. The viewer now has a **strip of that product's pictures** under the picture to jump between them; Previous and Next, Esc and the arrow keys work as before.
- List stays the default. Nothing else on the page changed.

**Technical**

- No SQL. The Gallery draws the thumbnails the page already holds, so it cannot disagree with the list.
- New `components/orders/PiProductGallery.tsx`; `PiImageViewer` gained optional `siblings` and `onPick`; the viewer's height budget grew by 64 px for the strip.
- Two guards freeze `piPreview.tsx` against main (`finalApprovalScope.test.ts`, `orderStartupShape.test.ts`). They now take exactly this strip back out before comparing (`withoutViewerStrip` in `lib/testing/presentationDiff.ts`), so any other change there still fails.
- Tests: `src/components/orders/piProductGallery.render.test.tsx`. Not seen signed in.

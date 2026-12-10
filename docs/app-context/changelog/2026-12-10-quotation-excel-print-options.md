# 2026-12-10 — Quotations: the print page's choices in the Excel too

Follow-up to 2026-12-10-quotation-print-options (owner: "add the same options to the Excel download too"). No SQL.

- The print page's choices box has a **Download Excel** button that follows the same three choices.
- **Without prices:** the Rate, Amount and Counted in total columns are hidden and empty. There are no totals, no bank block and no Fabric and packing sheet. The file is named "… without prices.xlsx".
- **Before GST:** the totals end at "Total before GST", with "GST @18% extra, as applicable".
- **Note:** the note prints in a row just above Subtotal.
- The builder's own Download Excel is unchanged.
- Code: `options` in `clientWorkbook.ts` and `clientWorkbookDownload.ts`, and the button in `DocumentScreens.tsx`. Tests are in `clientWorkbook.test.ts`. Dossier 29 section 50.

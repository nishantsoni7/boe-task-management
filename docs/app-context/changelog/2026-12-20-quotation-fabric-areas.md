# Quotations: fabric per area, from our stock or anywhere else (20 Dec 2026)

- **What.** A product's client choices take fabric areas (Seat, Back, Arms, Piping, Cushion suggested) from five places: Our stock (new picker with "pieces × metres per piece", only fabrics with enough), BOE Standard (now on every area), Client supplies it, Custom catalogue (we order it, client pays), Other (new). A stock choice shows the metres in stock now; the client's copy says where each comes from, never the metres or the rack.
- **Why.** Owner, 20 Dec 2026, fabric selection plan step 2.
- **Database.** `20271042000000_quotation_choices_stock_other.sql`: `quotation_line_choices_ok` re-created (sources stock and other, a `ref` on stock only). No table or row changes. NOT APPLIED: apply before the merge.
- **Rollback.** Revert the commit; re-create the checker from 20270828000000 once no row uses the new values.
- **Dossier.** `modules/29-quotations.md` section 63; `modules/17-inventory.md` §15.

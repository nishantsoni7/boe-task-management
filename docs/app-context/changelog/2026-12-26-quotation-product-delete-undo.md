# 26 Dec 2026: deleting a quotation product asks first, with Undo and Redo

- The bin on a product deleted it at once; it now asks "Are you sure you want to delete this product?".
- Undo delete and Redo in the quotation's top bar (Ctrl+Z, Ctrl+Y) go back through every product deleted since the page was opened, also after a Save. The old Undo brought back only the last one and rolled back later changes to other products.
- No SQL. Dossier 29.

# 2026-12-23 — Quotations: drawings on products, documents on the quotation

Owner request, 23 Dec 2026 (from a salesperson). Branch `feat/quotation-files`. SQL: `20271054000000_quotation_files.sql` (a private bucket, one column on `quotation_lines`, the closed table `quotation_documents` with three functions, `quotation_save` re-issued). APPLIED 23 Dec 2026 after a verified backup, before the merge.

- Every product: "Attach drawing or file", one or many, or drop them on the product. Saved with Save.
- The whole quotation: a highlighted strip first in the top panel, with the count. Saved at once.
- A "files" count beside Save. Team only: nothing reaches the client link, PDF or Excel.

Checks: the quotation test files and the database suite (230 checks) pass.

# 2026-12-28 · Sample BDPI: a part-billed PDF was refused

- **Cause:** the "Before Dispatch" PI (old order 477) calls the before-GST figure "Grand Total" and bills part in cash, which the reading was not told about.
- **What:** the model is told what each total means; a printed cash amount is added to the GST total; per-piece fabric and packing figures are read. The sums are still checked.
- **Migrations:** none. **Rollback:** revert the PR.

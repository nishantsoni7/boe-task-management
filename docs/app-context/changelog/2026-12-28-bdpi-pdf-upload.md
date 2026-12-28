# 2026-12-28 · Sample BDPI: PDF upload

- **Owner:** also allow PDF uploads.
- **What:** New BDPI takes `.xlsx` or `.pdf`. A PDF is read by the AI, refused unless its figures add up, shown for checking, and saved on Confirm. No pictures from a PDF. Excel works as before.
- **Cost:** each PDF reading bills Anthropic API credit.
- **Migrations:** none. **Rollback:** revert the PR.
- **Not verified:** no real PDF has been read, and the check screen has not been seen in a browser.

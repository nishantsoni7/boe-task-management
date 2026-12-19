# Vercel: a Redeploy always builds (19 Dec 2026)

- **What.** `scripts/vercel-ignore-build.sh` skipped a Redeploy from the Vercel dashboard ("Canceled", 4 s), because it rebuilds the commit already live and nothing had changed outside docs. So a new or changed environment variable could never take effect. Found while adding `ERP_STOCK_FEED_KEY` for Fabric Stock.
- **Now.** When the commit being built is the one already live, it always builds. Docs-only merges and previews are still skipped as before.
- **Database.** No SQL.
- **Dossier.** `modules/08-platform-core.md`.

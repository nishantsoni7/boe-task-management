# 24 Dec 2026: Hotel Catalog, the client's catalogue and the master catalogue

- The owner's approved three-page design, drawn by the app: overview, Sleep & living, Work & storage. The Wingback Channel sample comes out with 0 differing pixels against the approved PDF and PNGs (144 DPI, Poppler).
- **Publish** on a collection (needs "Lock designs"): the name a client reads, the wood and fabric names, and the close-up of each, chosen on a locked picture.
- **Master catalogue** screen: every published collection and the team's own intro, middle and end pages in one list. Tick all, several or one; three file kinds; preview, download, and a share link that works for 30 days.
- The old PDF, a page per piece, is now called "Detailed PDF" and is unchanged.
- Migration `20271066000000_hotel_catalog_master_catalogue.sql`: three columns on `hotel_catalog_collections`, table `hotel_catalog_master`, and the private bucket also takes PDF up to 50 MB. **NOT APPLIED. Apply it BEFORE the merge**: every catalog page reads the new columns.
- Rollback: revert the pull request; the columns and table can stay.
- Dossier 21, section 38.

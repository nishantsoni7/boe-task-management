## 2027-01-02: The automatic photo reading starts working (branch `fix/pricing-photo-reading-never-ran`; migration `20271101000000_pricing_photo_auto_where.sql`, APPLIED 2027-01-02 by the owner; first run 14:35 IST: 20 photos read, 9 copied, Rs 0.53)

- Since it went live on 31 December it had read no photo: the live API refuses an update without a condition, and four had none. The button on Price learning failed too.
- The four database functions are corrected; nothing else changes. No app code changes.

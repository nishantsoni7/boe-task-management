## 2026-12-16 — Draft Orders (ClickUp): older and export Excel layouts are read

- Excels that are not a BOE PI (older layout, export sheets in dollars, euros or dirhams, sample and status sheets) now show their products. On the backup, unreadable orders fall from 176 to 18; all 13 open ones read.
- Prices in another currency are shown in that currency, give the order no rupee value and cannot start payments.
- No SQL. Reader version 2: the job reads every order again by itself (about three runs).

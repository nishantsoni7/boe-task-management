# Sales performance: shading key hidden while no targets exist (17 Dec 2026)

- **What.** Owner's request after seeing the live page: the Month by month table showed "Shade shows % of that month's target" with four swatches even though no month has a target yet, so nothing is shaded. The key now shows only once some month has a sales target (set in Team Today).
- **Not changed.** The figures, the shading rule itself, access, the database. No SQL.
- **Tests.** `salesBoard.render.test.tsx`: the key shows with targets and is absent with none.
- **Dossier.** `modules/01-orders.md`.

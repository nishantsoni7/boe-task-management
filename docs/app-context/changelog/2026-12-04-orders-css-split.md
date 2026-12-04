# Orders-only styles load with Order Management (4 Dec 2026)

- Rules used only by `/orders` screens moved from `src/app/globals.css` to `src/app/orders/orders.css`, imported by `src/app/orders/layout.tsx`. No declaration added or dropped.
- Other pages download a smaller stylesheet. Expected gain on a normal open is small (under 0.1 s); Orders pages gain nothing.
- Trap: `orders.css` loads after `globals.css`, so a shared rule in `globals.css` cannot override an Orders rule of equal specificity.
- No SQL.

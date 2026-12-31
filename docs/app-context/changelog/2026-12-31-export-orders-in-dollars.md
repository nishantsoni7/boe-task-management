## 2026-12-31: Export orders in dollars (branch `feat/export-order-sheets`; migration `20271095000000_order_submission_usd_rate.sql`, APPLIED 31 Dec 2026; PR #1485, live 14:00 IST)

- **Upload PI** accepts an export price sheet. Only the FOB dollar prices are read; ex-factory prices are ignored. The person types the rupees per dollar before saving.
- **Dollars are the main amount** on the PI, Edit PI, the PI versions, the client's PDF and the Order's PI and payment figures. The rupees and the rate stand beside the total.
- **Payments:** a payment on an export PI can carry the rate its bank gave. It then counts at the dollars it bought, so a change in the rate does not make a client who paid 40% look short. The rupees received stay as they were recorded. Its recorder can set the rate while Finance has not verified it; after that, an administrator or somebody who approves Finance payments.
- **GST:** an export sheet that leaves GST blank has no GST.
- **Old ClickUp orders:** an export sheet there now shows its FOB prices and subtotal.
- Rupee PIs work as before. Dashboards, incentives, lists and Finance screens stay in rupees.

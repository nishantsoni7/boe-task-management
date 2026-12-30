# 29 Dec 2026: product pictures on the Order's Approvals tab

The table, the choose window and the rounds panel had a place for the product's picture that stayed empty: they matched the database's line number (`B001`) against the Order row's formatted one (`BE0001`). `rowForSeq` (`src/lib/orders/finishApprovals.ts`) matches both. No SQL.

Product pictures also added to the approved copy PDF, the client page's lists, sign check and By material cards, and the staff By material cards. The client page's product sections and the approval PDF already had them.

The approved copy PDF is now product by product (owner, 29 Dec): each product's Order code (524-BE0001, from `order_product_codes`), photo and approvals in one material order (wood, metal, fabric, rope, marble, wicker), the signature, then a lookbook page (6 products large, up to 12 smaller). Page sums are `approvedPages` in `finishApprovals.ts`; the block heights in `client.module.css` must match `blockHeight`. The client page and approval PDF now show the same Order code. `productPicturePaths` is now `productFacts`.

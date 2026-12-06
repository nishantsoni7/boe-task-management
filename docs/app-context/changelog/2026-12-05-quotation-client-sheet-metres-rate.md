# 2026-12-05 — Quotations: the client link's fabric sheet shows metres and rate

The Fabric and packing sheet showed the full working (fabric per piece x pieces = fabric considered x rate per metre = amount) only on the PDF a staff member downloads. On the client's own link it showed the shorter sum. After this change the client link shows the same full working.

One small database change is needed (migration `20270914000000_quotation_costing_view_metres_rate.sql`): the function that prepares the client's copy also passes the metres per piece and the rate per metre of a priced fabric. No table and no saved data changes, so no backup is needed first. It takes effect for a quotation's client link and for every version sent after it is applied; a version already sent keeps the shorter sum until a new version is sent. The Excel download is unchanged.

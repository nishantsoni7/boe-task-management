## 2027-01-02: AI summary and score on a lead (branch `feat/lead-score`; migration `20271107000000_sales_lead_reads.sql`, apply BEFORE the merge)

- Owner approved the plan, a test on 50 past leads (project type and size right on all 50) and a clickable preview.
- Each lead shows what the client wants in two lines, a score out of 10 with its reasons, and what is still to ask. When the size is not known it says "Ask first" and gives no score.
- AI only takes out the facts. The points are a fixed rule in the code. A fact a person fills in always wins, and the score follows it at once.
- My day: when leads are urgent for the same reason, the best score comes first.
- A client's next WhatsApp messages in the first 3 days are now kept with the enquiry. Before, they were dropped.
- **What leaves BOE One:** the client's words and the team's updates, with phone numbers and emails masked. Never the name or number.
- **Cost:** about $0.005 a reading, at most 800 leads in 24 hours.
- **Database:** one new server-only table, three triggers, three new functions, two replaced. No stored lead is changed.
- **Rollback:** revert the commit, then follow the ROLLBACK note at the top of the migration.

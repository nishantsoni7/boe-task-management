## 2027-01-02: The Size choice on Lead Master too (branch `feat/lead-master-size`; migration `20271111000000_sales_lead_master_size_filter.sql`, apply BEFORE the merge)

- Owner: "Add the size filter to Lead Master too". Any size, Big and medium, Big, or Medium. The period cards, the counts by person and the list follow it.
- **Database:** one read-only function with one more parameter. A call without it answers as before. No row changed.
- **Rollback:** revert the commit, then follow the ROLLBACK note at the top of the migration.

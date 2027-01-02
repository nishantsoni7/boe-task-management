## 2027-01-02: A Size filter on the Lead Board (branch `feat/lead-board-size`; migration `20271110000000_sales_board_size_filter.sql`, apply BEFORE the merge)

- Owner: "Add a big and medium filter to the Lead Board". Filters now starts with Size: Big and medium, Big, or Medium. The columns and the counts follow it.
- Big is 200 or more seats or pieces, or 25 or more rooms. Medium is 50 to 199, or 10 to 24 rooms. What a person wrote as the quantity wins over what AI read.
- Leads AI has not read (old ClickUp leads) have no size and do not show under this filter.
- **Database:** functions only, no row changed: one new, two with one more parameter. A call without it answers as before.
- **Rollback:** revert the commit, then follow the ROLLBACK note at the top of the migration.

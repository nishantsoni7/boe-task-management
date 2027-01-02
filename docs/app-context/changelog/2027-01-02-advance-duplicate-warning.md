## 2027-01-02: Advances warn before the same one is saved twice (branch `feat/advance-duplicate-warning`; no SQL)

- Owner's "Yes, add it", after a save that seemed stuck had in fact been saved.
- Same employee, amount and date as an advance already there: it is not saved, the form says so, and "Save a second advance" saves it anyway. A cancelled advance does not count.
- **Rollback:** revert the commit.

## 2027-01-02: The Order Management tile counts revised PIs too (branch `feat/tile-counts-revised-pis`; no SQL)

- Owner's yes to "Should revised PIs count on the Order Management tile too?". "N waiting" is now the new PIs plus the revised PIs on running orders that wait for an approver.
- A revised PI leaves the number when it is approved or rejected. After approval it waits on Operations, which is not counted.
- One extra count request, only for people who can approve PIs. If it fails, new PIs are still counted.
- **Not counted:** change requests and documents.
- **Rollback:** revert the commit.

## 2027-01-02: The update box asks how big the project is (branch `feat/ask-size`; no SQL)

- Owner: "Yes, build it", after a clickable preview. Most open leads have no size, so they have no score and no Size filter can find them.
- While the size is unknown, an update is saved only with a number (seats, rooms or pieces) or "Not known yet", which keeps the question away for 7 days. Never asked with "Not responding" or the No answer button.
- The size is saved in the lead's Quantity, as Edit details does. No database change.
- **Rollback:** revert the commit.

# 2026-12-30: Attendance request panel, Informed / Uninformed, and the phone alert (branch `feat/attendance-request-review`)

- The review panel says what is asked, for when and what it costs in the biggest words, with the salary choice and Reject / Approve on one screen. The Login-as-member button no longer covers Approve.
- The list and the launcher card use the same plain words. A pending request whose day has passed is marked.
- Every late coming, early going, break and half day or leave is marked Informed or Uninformed on the Month register (view "Informed or not", the day's box, Excel). A marking only: no pay, no score.
- A phone alert for an attendance request shows who, what and when, never the reason, one banner per request. Phone alerts themselves still have to be switched on: `scripts/setup-phone-alerts.mjs`, then dossier 12 section 8d.
- No migration. Rollback: revert the pull request.

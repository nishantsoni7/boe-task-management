# 31 Dec 2026: the client's material has its own list for Operations

On Approvals for Operations, a finish that only waits for the client's material to arrive is listed under "Waiting for the client's material", not "To answer". It no longer counts as an approval to check there or on the For you card. If Operations still has something to answer on it (can we make it, a change, more pieces), it stays under "To answer".

No SQL: `order_finish_my_work` is unchanged, the screens split its list with `onlyToReceive` (`src/lib/orders/finishApprovals.ts`). The Order's own Approvals tab is unchanged.

Rollback: revert the pull request.

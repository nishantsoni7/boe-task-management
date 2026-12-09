# 2026-12-09 — Orders dashboard: bordered Watching list, empty goes to Confirmed Orders

On the approver's Orders dashboard the Watching list now sits on a bordered white sheet like Needs your action, so its edges show. When nothing is waiting and nothing is watched, the page opens Confirmed Orders instead of an empty page (never after a failed read, never under View As).

CSS and one component (`DecisionCards.tsx`), no SQL.

# 2026-12-25 — Follow-ups: quiet cards, titles only, details on a point

Owner request ("does not look soothing"); he picked mockup 1 of 4 and asked for details and titles only. Branch `feat/follow-ups-quiet-cards`.

- Plain white boxes. No colour per person, no red bars or badges; the days waiting are small grey text.
- The board shows titles only. The latest note and the task status are inside the point.
- A thin line and space part the name from its points; Talk is a round play button beside the number of points.
- Details: "+ Add details" while adding a point, or in the opened point. Talk shows them under the title.
- The "Add a point for" names row is gone; "+ Person" finds anyone.

Migration `20271068000000_follow_up_details.sql`: one nullable column, `follow_up_items.details`. Goes in BEFORE the code, which reads the column.

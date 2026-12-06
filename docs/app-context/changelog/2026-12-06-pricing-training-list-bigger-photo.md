# 2026-12-06 — Pricing Training: the list's product photo is bigger and whole

Pricing → Training listed every case with a 56×46 thumbnail cropped to fill that box (`object-fit: cover`), so a product's shape at the edges was cut off. The owner asked for it to be fully visible and about double the size.

`TrainingList.tsx`'s row photo now uses a new CSS class, `thumbLg` (112×92, `object-fit: contain`), instead of the shared `.thumb` class. `.thumb` itself is unchanged and stays as it was for the other three screens that use it in a tight space (Price logic's column headers, the "This one is different" case picker, Upload workings' queue) — none of those were asked for and a shared resize would have cropped or crowded them.

No database change.

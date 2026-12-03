# 2026-12-03 — Image Editor: Hotel Catalog size boxes no longer change when you scroll (no SQL)

- **Why.** Saving the round coffee table at 30 across stored 17: the box still had focus when the page scrolled to Save, and scrolling over a focused number box changes it.
- **What.** Each box on the Standard sizes screen lets go of focus when the mouse wheel turns over it, so the page scrolls and the number stays.
- **Tested.** Catalog tests 51 of 51 (new: the size box drops focus on a scroll). Detail: `modules/21-image-editor.md` section 18.
- **Rollback.** Revert the pull request.

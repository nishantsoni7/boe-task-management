# 2026-12-07 — Quotations: Copy and Paste buttons under a product's picture

Owner, after confirming that Ctrl+C / Ctrl+V on a picture works: "add the copy and paste picture buttons".

Under each product's picture, below Improve, Replace and Remove, there is now a second row:

- **Copy picture** on every product that has a picture.
- Once a picture is copied (by this button or by Ctrl+C), every other product shows **Paste**. On a product with no picture yet it reads **Paste picture**. Pressing it gives that product the copied picture.
- The product the picture came from shows no Paste.
- The Copy button also puts the picture on the clipboard, so Ctrl+V works after it too.
- Only on a quotation that can be edited. On a phone the two buttons stand one above the other.

The copied picture is remembered in the open tab only. A picture from outside BOE (a screenshot) is still pasted with Ctrl+V.

No migration. The same storage file is used again; nothing is uploaded twice. Test: `pictureClipboard.dom.test.tsx`.

Rollback: revert this pull request. Nothing in the database changes.

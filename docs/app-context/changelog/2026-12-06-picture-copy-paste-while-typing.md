# 2026-12-06 — Quotations: copying and pasting a product picture works even with the cursor in a box

Owner, with a screenshot of QT-NS-01035 (Big long table and Small long table): the option to copy a picture from one product and paste it into another (for repeated products, instead of improving the same picture again) "is not working".

The cause: Ctrl+C and Ctrl+V on a picture (PR #900, 18 Nov 2026) were ignored whenever the typing cursor was still inside a box (Product, Dimensions, Quantity, Price). Right after typing the quantities that is nearly always true, so nothing happened and nothing on screen said why.

Now the mouse pointer decides:

- Point at a product's picture and press **Ctrl+C**: the picture is copied, even if the cursor is still in a box. Only when some text is selected does Ctrl+C copy that text instead.
- Point at another product's picture and press **Ctrl+V**: the copied picture (or a picture copied from anywhere else) becomes its picture, even if the cursor is still in a box. Plain words on the clipboard still go into the box.
- A picture reached with the Tab key is forgotten when focus moves away, so a later paste into a box cannot land on it.

No migration. Test: `pictureClipboard.dom.test.tsx`.

Rollback: revert this pull request. Nothing in the database changes.

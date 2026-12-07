# 2026-12-07 — Lead Master: the lead's photos and files in the drawer

The owner: "Show the files in the Lead Master drawer too".

**What is new**

- Opening a lead in the Lead Master shows a "Photos and files" section between Details and History, when the lead has any:
  one row per update that brought files, newest first, with who added them and when. That covers the enquiry's files from
  Add lead, a repeat enquiry's files, and files added to updates on the Lead Board.
- They look and open as on the Lead Board: pictures as small squares, other files as a chip with the name and size; each
  opens in a new tab.
- A lead with no files shows no section.

**Database:** none. The drawer already received the updates and their files; it now shows them. Who may see them is
unchanged: whoever may open the lead.

**Code:** the Lead Board's file list and link signing moved to `LeadFileList.tsx`, shared by both screens; the Lead Board
works as before.

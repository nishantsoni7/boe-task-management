# 24 Dec 2026: Access made simple, and one switch per Image Editor section

- The Control Center opens on Access. Pick a module, see who has it, open a person, switch on what they need. "By person" is the same screen turned round.
- Viewer, Contributor, Manager and Authorities are gone from the screen. Every permission is a switch or a tick with one line saying what it does, and one sentence says the result before Save.
- Studio Image, Hotel Catalog and Fabric Catalog Images can each be given alone. A section that is off is gone from the menu, and its address and server routes refuse.
- The Home dashboard and the Authorities page are removed; their addresses go to Access.
- Migration `20271061000000_image_editor_sections.sql` (new rows only: four actions, and a copy of what people hold today, so nobody gains or loses access) must be applied BEFORE the deploy. Rollback: revert the pull request, then the one delete in its header. Dossiers 09 (3b), 10 and 21.

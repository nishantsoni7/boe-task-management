# 2026-12-28: Access, Save no longer waits for the list to reload (branch `fix/access-save-speed`)

Save finishes when the write succeeds; the changed row updates at once and the matrix reloads in the background. Screen only, no migration.

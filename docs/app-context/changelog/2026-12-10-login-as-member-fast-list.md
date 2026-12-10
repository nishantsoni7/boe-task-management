# 2026-12-10 — Login as member: the member list appears fast

Code only. No SQL.

- The owner reported the Login as member search as very slow. The search itself filters in the browser; the wait was the list: every open, and again after every swap (the page reloads), ran a fresh server call that checked the sign-in, read the role, then read all members, one after another.
- The list the admin last loaded is now kept for the tab (sessionStorage `boeLoginAsMembers`, tied to that admin, cleared on sign-out) and shown at once; a fresh copy replaces it quietly.
- The fresh read starts when the pointer rests on (or the keyboard focuses) the button, never on page load, so it is usually done by the click.
- `/api/impersonation/members` reads the list at the same time as the admin check; nothing is sent until the check passes, and a request with no token is refused before any read.
- Search filters one prepared lower-cased string per member and lets typing run ahead of the list (`useDeferredValue`).
- Files: `src/components/layout/LoginAsMemberWidget.tsx`, `src/lib/impersonation.ts`, `src/app/api/impersonation/members/route.ts`, `src/lib/impersonation.test.ts`; dossier 08, `01_APP_CONTEXT.md`.
- Not measured live: the first open after the server has been idle can still wait on its start-up.

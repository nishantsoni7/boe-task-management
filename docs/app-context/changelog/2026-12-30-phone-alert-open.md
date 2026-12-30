# 2026-12-30: A tapped phone alert no longer loads for ever (branch `fix/phone-alert-open`)

The first real phone alert arrived, but the page it opened stayed on "Loading..." through seven refreshes. The server
answered every time; the page never asked for any data.

- Cause: the sign-in library takes one browser lock shared by every open BOE One window. Android puts a background
  window to sleep, and a window asleep at the wrong moment keeps the lock, so every other window waits for ever. The
  library's own 5 second limit does not apply: `supabase-js` 2.106.1 passes it on as `undefined`.
- Fix: `src/lib/supabase/client.ts` gives the library a lock that covers this window only. It affects every page.
- Safe because reads inside one window are still queued by the library, and the server accepts a just-used refresh token
  again for 10 seconds (Supabase, Authentication, Sessions), which covers two windows renewing together.
- Shown with two real Chrome windows running this file, one of them asleep: before, the second never answered (13 s, 2 of
  2 runs); after, under 0.1 s (2 of 2). `client.dom.test.ts` fails without the fix.
- No migration. Rollback: revert the pull request.

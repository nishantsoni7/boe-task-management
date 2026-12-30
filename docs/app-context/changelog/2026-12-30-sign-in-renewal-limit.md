# 2026-12-30: A sign-in renewal gives up after 8 seconds (branch `fix/sign-in-renewal-time-limit`)

Follow-up to #1468. Pages were reported stuck on their grey bars. The main cause was a window still running the code from
before #1468; this closes the one gap found while checking.

- Gap: the session is renewed about once an hour and every read waits for that request. It had no time limit, so one lost
  on a dead connection held up every page in that window for ever.
- Fix: `src/lib/supabase/client.ts` gives that one request 8 seconds. The library then asks again by itself, for up to
  about 30 seconds, and does not sign the person out. No other request has a limit.
- If the connection stays dead throughout, the page goes to Sign in, as it already did when offline. The session is kept.
- Reproduced with the real library, not seen on the live site. `client.dom.test.ts` fails without the fix.
- No migration. Rollback: revert the pull request.

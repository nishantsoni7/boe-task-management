# 2026-12-19: Connect WhatsApp, launch option and real steps (no SQL)

Owner: connect the company number so no lead is missed. Branch `fix/whatsapp-connect-launch`.

- **Code.** Control Center > WhatsApp connection now opens Meta's pop-up with `featureType: 'whatsapp_business_app_onboarding'` and `sessionInfoVersion: '3'` next to `setup: {}`. Meta's own "Check a launch config" reads that as: version v4, WhatsApp Business app onboarding On, session info 3. The on-page steps now say what the owner met: disconnect the AI assistant on the phone first, press Edit Settings (not Continue), enter the number, and stop if it asks for an SMS or phone-call code.
- **Guard test.** `whatsappRoute.test.ts` bans the text `whatsapp_business` in every non-test file under `src/`. That page is now excused for that one value only, and the test pins that it fetches nothing and names no sending address or token.
- **Not changed.** No database change, no route change, nothing sends a message.
- **Found while connecting (also in dossier 28, traps):** Tech Provider onboarding had to be started in Meta's dashboard (done 2026-12-19, ~12:55 IST); Continue as <name> closes the pop-up; the AI assistant (error 3441060) blocks the number.
- **Not verified:** the pop-up's screens after the phone number step, and a finished connection, were not seen when this was written.

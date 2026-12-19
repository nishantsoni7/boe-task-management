# Sales: no WhatsApp lead is missed (19 Dec 2026)

- **Why.** The owner, before the company WhatsApp number is connected: "none of the leads should be missed in any case". Reading the capture against Meta's reference found four ways a lead could be lost.
- **A first message WhatsApp cannot pass on** (Meta sends it as "unsupported", error 131060, typically the first time a client writes) was dropped. It is now held; the readable message that follows is judged with it as before. If none follows within 10 minutes it becomes a lead tagged **Check** and the people who allot are told to read it on the company phone.
- **A client with a hidden number** (a WhatsApp username) cannot become a lead. The people who allot are now told, once in 3 days per client, with the name and the words.
- **Every delivery from Meta is kept for 30 days** before it is read, and marked done or a problem. Nothing is answered and forgotten any more.
- **Three alarms to Admins**, raised by the two daily Sales alert runs: a chat could not be saved; no chats arrived for a working day; the automatic lead check is failing (usually the Claude credit).
- **Control Center > WhatsApp connection** shows "Last chat received" on top.
- **Database.** Migration `20271040000000_sales_whatsapp_safety.sql`: two new tables closed to the browser and seven new functions. The capture itself is not replaced. **Apply state: APPLIED on 19 Dec 2026 at 11:05 IST, before the merge** (one transaction, then recorded with `migration repair`; checked after: both tables with row level security, seven functions, the capture unchanged). Rehearsed first in a rolled-back transaction (self-checks passed, zero residue). It was first numbered 20271039000000; a parallel pull request (#1310) had taken and applied that number the same morning, so it was renumbered before it was applied.
- **Rollback.** Revert the code first, then the drops listed in the migration's header. Leads and notices it created stay.
- **Also found.** Meta resends for up to 7 days, not 36 hours (dossier corrected). A Check lead is given by the next morning's run. The company number is still not connected: Meta's approval is in place (30 Nov), the connect step is the owner's.
- **Not built.** A list of hidden-number chats, and a button that replays a kept delivery.

# 2026-12-14 — Lead Board: the first contact is written in the "One fact before…" box

Owner, on a salesperson's screenshot: moving a new lead (Isprout) to Converted showed "needs first contact logged first. Open the lead and log it", and nobody knew what to log. The rule stays (a lead leaving New needs a first contact); the box now asks for it.

No migration.

- The box asks "Brief of your conversation with the client" (owner's wording request, 14 Dec: a brief of the conversation, with an example of what to write) when the first contact is missing. Save and move saves that line as an ordinary update (the contact is logged and a New lead becomes Under Process), then saves any other facts asked, then moves the lead; for Converted it opens "Client confirmed the order?" as before.
- A missing quotation still has to be logged on the lead.
- Code: `src/components/salesLeads/useLeadWork.tsx` (`GateDialog`, `saveAndMove`); test `gateDialog.dom.test.tsx`. Dossier 28, last section.

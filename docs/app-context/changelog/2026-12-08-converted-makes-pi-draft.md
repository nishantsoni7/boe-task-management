# 2026-12-08 — A lead marked Converted now makes its PI draft

When a salesperson marks a lead **Converted**, the app now asks which quotation the client accepted, makes that quotation's **PI draft in Order Management**, and only then moves the lead. Before, Converted changed the lead's status and nothing else, so a confirmed order reached Orders only if somebody remembered the separate button.

**What the salesperson sees**

A pop-up, **"Client confirmed the order?"**, whichever way the lead is moved to Converted (dragging it, the Move list, the status menu in the lead pop-up) and also from **Create PI draft** on the lead's quotation line:

- The lead's quotations to choose from. With one quotation it is already picked.
- What was checked on it: every product has a name, quantity, price and picture; the person can make PIs in Order Management. A yellow line warns when the saved quotation was changed after the version last sent to the client.
- One sentence on what will happen, and the button **Make PI draft**. "Keep it where it is" changes nothing.
- If a product is missing a picture or a price, the button becomes **Open the quotation**.
- A lead with no quotation is told to make the quotation first, with a **Make quotation** button (your decision 1).

After the press the PI draft page opens. Nothing is sent to anyone: the PI is a Draft until it is submitted there.

**Why it is safe**

- The PI draft is made **first**; the lead moves **after** it is saved. If anything fails on the way, the lead stays where it was.
- A quotation holds one PI. Pressing again opens the same draft; it never makes a second one.
- The saved quotation is read again at the moment of the press, so a change made while the pop-up was open is caught.
- What the lead itself still needs (requirement, project value, a first contact) is asked before the pop-up, in the same small box as before.

**What it does not do**

- It does not ask for payment and does not make payment mandatory (your decision 2). That belongs to the PI draft page, release 2.
- It does not remind anybody about an unsent draft (release 3) and has no path for a client who backs out (release 4).
- Leads already in Converted are not changed. "Create PI draft" on such a lead makes the PI and leaves the lead as it is.

**How it is built**

No database change. `ConvertDialog.tsx` (new) holds the pop-up; `useLeadWork.tsx` opens it for every move to Converted; `LeadQuotes.tsx` opens it from Create PI draft; `convertNeeds` in `board.ts` asks the lead's own facts first. The PI is made by the existing `makePiDraft`, unchanged, through the same path as an uploaded PI.

**Checked:** type-check, lint, and 507 tests in the Sales lead and quotation folders, including the new pop-up test. **Not checked:** signed in, in a browser, with a real quotation.

# 2026-12-08 — The PI draft page now shows the next step

Second release of "a lead marked Converted makes its PI draft". The first release takes the salesperson from the lead to the PI draft. This one makes the PI draft page say, by itself, what to do next.

**What the salesperson sees**

Four steps across the top of the PI draft page, in the order the work is done:

1. **Check the PI**: client and products are complete, or what is missing. "Change PI" uploads a corrected PI.
2. **Order details**: what is still needed (confirmation date, dispatch date and so on), with a "Fill order details" button.
3. **Payment**: how much has been received against the standard advance, with an "Add payment" button.
4. **Submit for approval**: open as soon as steps 1 and 2 are done.

One step is marked **Next** and holds the only solid button on the page, so there is one obvious thing to press. Finished steps show a tick.

**Payment (your decision 2)**

Payment is asked for, but it is not made mandatory. While the advance is short, step 3 is Next and step 4 offers "Submit with a reason": pressing it opens the usual Submit steps, which ask for the reason (Against client PO, Sample order, Other). Approval still needs the advance verified by Finance, as before.

**What changed on the page**

- The "Submit for approval" card that stood beside the payment is removed. Its job is done by the four steps.
- "Add payment" on the payment card is now a quiet button while the steps are shown, because the steps hold the solid one.
- The steps are shown only to whoever can submit the PI. A reviewer, Finance and anybody reading see the page as before.
- On a phone the four steps stack in one column.

**What it does not do**

- No reminder about a draft left unsent (release 3) and no path for a client who backs out (release 4).
- Nothing about how a PI is submitted, checked or approved is changed: every button runs a door the page already had.

**How it is built**

No database change. `PiNextSteps` (in `PiCompletionPanel.tsx`) draws the steps from `buildNextSteps` (in `piCompletion.ts`), which reads the same checks the Submit card used. `PiSubmitCard` and its styles are deleted.

**Checked:** type-check, lint, and the test files that name the changed pieces. **Not checked:** signed in, in a browser, with a real PI.

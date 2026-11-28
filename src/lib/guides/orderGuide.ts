import type { Guide } from './types'

// The Order Management guide for the Sales team: the same wording as the PDF "BOE One Order Management Guide" (16 Nov 2026),
// one section per slide, with the cover and the closing slide turned into the page header and footer.
// When the Orders screens change, change the words here and replace the pictures and PDF in storage (see the Orders dossier).

const shot = (file: string, alt: string, w: number, h: number) => ({ file, alt, w, h })

export const ORDER_GUIDE: Guide = {
  key: 'order',
  module: 'orders',
  title: 'Order Management on BOE One',
  tagline: 'What you can do, how it is better than ClickUp, and every step from PI to order.',
  audience: 'For the Sales team · With screenshots of every screen',
  pdfName: 'BOE One Order Management Guide.pdf',
  closing: 'Find it in Orders: Dashboard, Confirmed Orders, PI Drafts, Notifications',
  sections: [
    {
      id: 'what-you-can-do',
      eyebrow: 'The new interface',
      title: 'What you can do in BOE One',
      blocks: [{
        kind: 'cards',
        items: [
          { title: 'Nothing to type', text: 'Upload the PI workbook. Every detail is read from it.' },
          { title: 'A clear checklist', text: 'The PI page shows what is still needed to submit.' },
          { title: 'Record the advance', text: 'Add payment with proof. Finance verifies it.' },
          { title: 'Know the status', text: 'Draft, Submitted, Returned, Closed or Approved, always clear.' },
          { title: 'Follow the order', text: 'One page with status, dates, documents and payments.' },
          { title: 'Change it properly', text: 'Edit PI or Request a Change, so everyone sees what changed.' },
        ],
      }],
    },
    {
      id: 'better-than-clickup',
      eyebrow: 'Old and new',
      title: 'Better than ClickUp',
      blocks: [{
        kind: 'compare',
        old: {
          label: 'ClickUp (old)',
          picture: shot('clickup-orders.png', 'The old ClickUp Running Orders list', 1508, 646),
          lines: ['Fabric and finish tracked by hand in tags.', 'Payments sat in a separate list.'],
        },
        now: {
          label: 'BOE One (new)',
          picture: shot('order-list.png', 'The new Confirmed Orders list', 1544, 578),
          lines: ['Advance %, Factory Status and Pendencies on every row.', 'Documents, payments and history on one order page.'],
        },
      }],
    },
    {
      id: 'side-by-side',
      eyebrow: 'Old and new',
      title: 'Side by side',
      blocks: [{
        kind: 'table',
        head: ['What', 'In ClickUp', 'In BOE One'],
        rows: [
          ['Start an order', 'A task with the PI attached', 'Upload the PI workbook. Every detail is read from it'],
          ['Advance', 'A Payments Details list', 'Add payment on the PI, with proof. Finance verifies it and the 40% rule is checked for you'],
          ['Approval', 'An approval status in the task', 'Submit for review. Management approves, returns or closes it'],
          ['Order number', 'A project code field', 'Given automatically when the order is approved'],
          ['Documents', 'Files attached to the task', 'Excel, ERP file, pictures ZIP and PDF, made from the PI'],
        ],
      }],
    },
    {
      id: 'orders-dashboard',
      eyebrow: 'Your starting point',
      title: 'The Orders dashboard',
      picture: { ...shot('order-dashboard.png', 'The salesperson Orders dashboard', 1568, 396), top: true },
      blocks: [{
        kind: 'points',
        items: [
          { lead: 'Waiting for approval:', text: 'PIs you submitted. A returned PI shows here with a note.' },
          { lead: 'This month and last month:', text: 'your confirmed orders, product value before GST.' },
          { lead: 'Advance below 40%:', text: 'clients to call for payment. Ready for dispatch lists finished orders.' },
        ],
      }],
    },
    {
      id: 'upload-the-pi',
      eyebrow: 'Step 1',
      title: 'Upload the PI',
      picture: { ...shot('order-upload.png', 'The Upload PI screen', 1568, 396), top: true },
      blocks: [{
        kind: 'points',
        items: [
          { lead: 'Use the BOE PI Master Excel', text: '(.xlsx, up to 10 MB). Download PI Format is on the PI Drafts page.' },
          { lead: 'Nothing to type.', text: 'Every commercial and product detail is read from the PI.' },
          { lead: 'No order number yet.', text: 'It is given after management approves.' },
        ],
      }],
    },
    {
      id: 'pi-drafts-and-status',
      eyebrow: 'Step 2',
      title: 'PI Drafts and their status',
      picture: {
        ...shot('order-drafts.png', 'The PI Drafts list', 1568, 544),
        note: 'Upload PI and Download PI Format are at the top right.',
      },
      blocks: [{
        kind: 'cards',
        items: [
          { title: 'Draft', text: 'You can edit it.', tone: 'pending' },
          { title: 'Submitted for Review', text: 'With management. Locked.', tone: 'working' },
          { title: 'Returned to Sales', text: 'Fix it and submit again.', tone: 'waiting' },
          { title: 'Closed (deal lost)', text: 'Final. Nothing more to do.', tone: 'blocked' },
          { title: 'Approved', text: 'A Confirmed Order was created.', tone: 'completed' },
        ],
      }],
    },
    {
      id: 'open-a-pi-draft',
      eyebrow: 'Step 2',
      title: 'Open a PI Draft',
      picture: shot('order-pi-top.png', 'The top of a PI Draft that management returned', 1544, 618),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Returned to Sales:', text: 'the card shows what management asked for.' },
          { lead: 'Draft reference', text: '(PID-…). The order number comes only after approval.' },
          { lead: 'Dates:', text: 'confirmed, PI uploaded, approved, due date and days left.' },
        ],
      }],
    },
    {
      id: 'complete-the-details',
      eyebrow: 'Step 2',
      title: 'Complete the details',
      picture: shot('order-pi-mid.png', 'Client, internal order details, supporting details and the advance payment card', 1544, 602),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Client and Internal order details:', text: 'fields marked * are required.' },
          { lead: 'Supporting details', text: 'are optional: highlight, sample, Client PO, Design Files.' },
          { lead: 'Advance payment card:', text: 'received, verified, and what is still short of 40%.' },
        ],
      }],
    },
    {
      id: 'add-the-advance',
      eyebrow: 'Step 3',
      title: 'Add the advance payment',
      picture: shot('order-add-payment.png', 'The Add payment form', 650, 638),
      blocks: [
        { kind: 'bignum', value: '40%' },
        { kind: 'points', items: [{ lead: 'of the Total before GST', text: 'is the advance we need verified by Finance.' }] },
        { kind: 'text', text: 'Example: a Total before GST of ₹1,20,000 needs ₹48,000 verified.' },
        { kind: 'text', text: 'Choose the payment mode, amount and date, add the proof, press Record payment. Nothing counts until Finance verifies it.' },
        { kind: 'text', text: 'Below 40%? You give a reason when you submit.' },
      ],
    },
    {
      id: 'submit-for-review',
      eyebrow: 'Step 4',
      title: 'Submit for review',
      blocks: [
        {
          kind: 'cards',
          numbered: true,
          items: [
            { title: 'Optional details', text: 'Only asked if optional items are empty: Proceed without these details? Go back, or Continue.', tag: 'Skipped if nothing is missing' },
            { title: 'Advance reason', text: 'Only asked if the advance is below 40%. Choose Reduced advance or No advance, and give the reason.', tag: 'Skipped at 40% or more' },
            { title: 'Final check', text: 'After you submit, you cannot edit this PI while it is with management. You can request a change.', tag: 'Always shown', highlight: true },
          ],
        },
        { kind: 'callout', text: 'Then the PI shows Submitted for Review. A return or close notifies you.' },
      ],
    },
    {
      id: 'confirmed-orders',
      eyebrow: 'After approval',
      title: 'Confirmed Orders',
      picture: shot('order-list.png', 'The Confirmed Orders list', 1544, 578),
      blocks: [
        {
          kind: 'points',
          numbered: true,
          items: [
            { lead: 'Status cards:', text: 'Running, On Hold, Ready to Dispatch, Dispatched, Cancelled.' },
            { lead: 'Advance %', text: 'turns red when it is below 40%.' },
            { lead: 'Factory Status and Pendencies', text: 'show where the order is and how many items are pending.' },
          ],
        },
        { kind: 'callout', text: 'You see your own orders by default. Search by project code, client or person.' },
      ],
    },
    {
      id: 'your-confirmed-order',
      eyebrow: 'After approval',
      title: 'Your Confirmed Order',
      picture: shot('order-page-top.png', 'The top of a Confirmed Order page', 1544, 608),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Order number and client.', text: 'Edit PI proposes a change.' },
          { lead: 'Alert card:', text: 'here PI V2 waits for Operations. Open the PI review thread.' },
          { lead: 'Status strip:', text: 'alignment, production, order type and dispatch progress.' },
        ],
      }],
    },
    {
      id: 'pendencies-documents-payment',
      eyebrow: 'After approval',
      title: 'Pendencies, documents, payment',
      picture: shot('order-page-mid.png', 'Pendencies, Documents and Payment on a Confirmed Order', 1544, 610),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Pendencies:', text: 'Fabric and Finish approvals, and a Pending from client list you keep.' },
          { lead: 'Documents:', text: 'Main PI version, ERP file, Pictures ZIP and PDF, then Design Files and Client PO.' },
          { lead: 'Payment:', text: 'verified, waiting for Finance, and the balance.' },
        ],
      }],
    },
    {
      id: 'changing-an-order',
      eyebrow: 'Changes',
      title: 'Changing an order after approval',
      blocks: [
        {
          kind: 'cards',
          items: [
            { title: 'Edit PI', tag: 'Products, prices, terms', text: 'Give a reason. The approver decides. If production has started, Operations answers each changed line: Can do, Cannot do or Needs discussion.' },
            { title: 'Request a Change', tag: 'Dates, client name, notes', text: 'For other changes to the order record. An admin approves the request.' },
          ],
        },
        {
          kind: 'cards',
          items: [
            { title: 'Operations has a question?', text: 'It comes to you through the approver, in the PI review thread. Your reply goes to the approver first, who passes it on. No new PI is needed.', highlight: true },
          ],
        },
      ],
    },
    {
      id: 'five-things',
      eyebrow: 'To finish',
      title: 'Five things to remember',
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { text: 'Upload the PI workbook. Nothing to type.' },
          { text: 'Complete the details. The checklist shows what is missing.' },
          { text: 'Add the advance: 40% of the Total before GST, verified.' },
          { text: 'Submit, then answer anything that is returned to you.' },
          { text: 'The order number comes after approval.' },
        ],
      }],
    },
  ],
}

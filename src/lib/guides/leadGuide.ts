import type { Guide } from './types'

// The Lead Management guide for the Sales team: the same wording as the PDF "BOE One Lead Management Guide" (16 Nov 2026),
// one section per slide, with the cover and the closing slide turned into the page header and footer.
// When the Sales screens change, change the words here and replace the pictures and PDF in storage (see the Sales dossier).

const shot = (file: string, alt: string, w: number, h: number) => ({ file, alt, w, h })

export const LEAD_GUIDE: Guide = {
  key: 'lead',
  module: 'sales',
  title: 'Lead Management on BOE One',
  tagline: 'What you can do, how it is better than ClickUp, and how to work every lead.',
  audience: 'For the Sales team · With screenshots of every screen',
  pdfName: 'BOE One Lead Management Guide.pdf',
  closing: 'Find it in Sales: My day, Lead Board, Notifications',
  sections: [
    {
      id: 'what-you-can-do',
      eyebrow: 'The new interface',
      title: 'What you can do in BOE One',
      blocks: [{
        kind: 'cards',
        items: [
          { title: 'See your day', text: 'My day lists what is due, most important first.' },
          { title: 'One place per lead', text: 'Call, WhatsApp, update and attach files from one popup.' },
          { title: 'Follow every stage', text: 'The Lead Board shows each lead in its stage.' },
          { title: 'Automatic leads', text: 'Website leads are allotted to you. No copying by hand.' },
          { title: 'Never lose a lead', text: 'Every open lead has a next step and a date.' },
          { title: 'Get help early', text: 'Managers see what is stuck or overdue, and can step in.' },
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
          picture: shot('clickup-leads.png', 'The old ClickUp lead board', 1508, 645),
          lines: [
            'On one board at hand-over, 292 of 375 open leads were overdue.',
            'Statuses mixed the kind of lead with how far the sale had come.',
          ],
        },
        now: {
          label: 'BOE One (new)',
          picture: shot('lead-board.png', 'The new Lead Board', 1568, 580),
          lines: [
            'One status shows how far the sale has come. Hot, Warm or Cold is separate.',
            'Every open lead has a next step and a date.',
          ],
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
          ['Status', 'Mixed the kind of lead with progress', 'One status: how far the sale has come'],
          ['Follow-up', 'Dates optional, many overdue', 'A next step and a date on every open lead'],
          ['Website leads', 'Copied by hand from a Google Sheet', 'Arrive by themselves and are allotted'],
          ['History', 'A comment, often a WhatsApp screenshot', 'Updates with files, newest first'],
          ['Same client twice', 'Could become several tasks', 'One phone number is one lead'],
        ],
      }],
    },
    {
      id: 'my-day',
      eyebrow: 'Your daily tool',
      title: 'My day',
      picture: shot('lead-myday.png', 'The My day screen', 1568, 684),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Next lead is on top.', text: 'It stays there until you act on it.' },
          { lead: 'Lists:', text: 'All, New, Overdue, Today and Hot. Start with New and Overdue.' },
          { lead: 'Four buttons:', text: 'Call, Update, WhatsApp and No answer.' },
        ],
      }],
    },
    {
      id: 'lead-board',
      eyebrow: 'The Lead Board',
      title: 'Every lead in its stage',
      picture: shot('lead-board.png', 'The Lead Board', 1568, 580),
      blocks: [
        {
          kind: 'points',
          numbered: true,
          items: [
            { lead: 'Seven stages', text: 'run left to right. Follow up later, Converted and Dead sit at the edge.' },
            { lead: 'Click a card', text: 'to open the lead. On a desktop, drag it to another stage.' },
            { lead: 'Search and Filters', text: 'find a lead by phone, name, location, segment, market, temperature or source.' },
          ],
        },
        { kind: 'callout', text: 'You see your own leads. Managers can see everyone’s.' },
      ],
    },
    {
      id: 'lead-popup',
      eyebrow: 'Click a card, or a lead in My day',
      title: 'The lead popup',
      picture: shot('lead-popup.png', 'The lead popup with its activity', 1475, 739),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'Status strip:', text: 'next follow-up, last update, Board status and Hot, Warm or Cold. It turns red when the follow-up is late.' },
          { lead: 'Client card:', text: 'Call now or WhatsApp, copy the number, requirement, project value, needed by.' },
          { lead: 'Activity:', text: 'write an update, tap a quick note, attach files. Everything is listed below, newest first.' },
        ],
      }],
    },
    {
      id: 'board-status',
      eyebrow: 'Moving a lead',
      title: 'Board status',
      picture: shot('lead-status-menu.png', 'The Board status menu', 1475, 739),
      blocks: [
        {
          kind: 'points',
          items: [
            { lead: 'New:', text: 'call within the hour.' },
            { lead: 'Under Process:', text: 'what, how much, which project.' },
            { lead: 'Visit / Meeting:', text: 'meet them; take the requirement.' },
            { lead: 'Potential Clients:', text: 'send the quotation; confirm budget and timing.' },
            { lead: 'Negotiation:', text: 'agree price and delivery.' },
          ],
        },
        {
          kind: 'callout',
          text: 'A card turns red after no update for: New 1 day, Under Process 7, Visit / Meeting 7, Potential Clients 7, Negotiation 3. Follow up later, Converted and Dead never go red.',
        },
      ],
    },
    {
      id: 'write-an-update',
      eyebrow: 'After every contact',
      title: 'Write an update',
      picture: shot('lead-popup-new.png', 'The update box with quick notes', 1475, 739),
      blocks: [
        {
          kind: 'points',
          numbered: true,
          items: [
            { lead: 'Write what happened,', text: 'or tap a quick note: Not responding, Shared quotation, Shared catalogue, Client will get back.' },
            { lead: 'Attach files', text: 'by button, drag and drop, or paste.' },
            { lead: 'Press Post update', text: '(or Ctrl + Enter). Check Next follow-up first.' },
          ],
        },
        {
          kind: 'example',
          good: 'Spoke to the F&B head. Needs 80 chairs, 40-room resort, March. Quotation going tomorrow.',
          poor: 'Called. Will follow up.',
        },
      ],
    },
    {
      id: 'what-a-move-asks-for',
      eyebrow: 'Moving forward',
      title: 'What a move asks for',
      blocks: [
        {
          kind: 'table',
          head: ['Move to', 'What the screen asks for'],
          rows: [
            ['Under Process', 'A first contact, logged (not needed for Visit / Meeting)'],
            ['Visit / Meeting', 'Nothing'],
            ['Potential Clients', 'The requirement'],
            ['Negotiation', 'The requirement, a logged quotation (Shared quotation), Project value and Expected timeline'],
            ['Converted', 'The requirement and Project value'],
          ],
        },
        {
          kind: 'callout',
          text: 'Moving back is never checked. When something is missing, a small box asks for it. Follow up later asks for a date, Dead asks for a reason.',
        },
      ],
    },
    {
      id: 'allocation-rule',
      eyebrow: 'Very important',
      title: 'The allocation rule',
      blocks: [{
        kind: 'statement',
        text: 'New leads come to you when New is empty and overdue is 30 or fewer.',
        sub: 'Website leads are handed out automatically today. Other lead sources will follow soon.',
      }],
    },
    {
      id: 'who-gets-the-next-lead',
      eyebrow: 'Allocation',
      title: 'Who gets the next website lead',
      picture: {
        ...shot('lead-master.png', 'The Lead Master with Auto-allot switched on', 1568, 669),
        note: 'Auto-allot is on. A lead nobody can take waits as Not allotted and is handed out the next working morning.',
      },
      blocks: [{
        kind: 'points',
        numbered: true,
        heading: 'What the system checks today',
        items: [
          { lead: 'Can be given leads', text: 'is ticked for you, and you are not set to Manual only.' },
          { lead: 'You punched in today.', text: '' },
          { lead: 'Under your daily limit', text: 'of new leads (25 a day by default).' },
          { lead: 'Fewest fresh leads first:', text: 'given in the last 7 days, open, not called yet.' },
          { lead: 'Then whoever waited longest', text: 'since their last lead.' },
        ],
      }],
    },
    {
      id: 'one-time-clean-up',
      eyebrow: 'Once, by hand',
      title: 'One-time clean-up after the move',
      blocks: [
        { kind: 'text', text: 'Your leads moved from ClickUp, so some statuses and details may not match. Please go through your leads once and fix them by hand.' },
        {
          kind: 'cards',
          items: [
            { title: 'Still active', text: 'Write an update and set the next follow-up date.' },
            { title: 'Will buy later', text: 'Move it to Follow up later and pick a date.' },
            { title: 'Not buying', text: 'Move it to Dead and choose a reason.' },
          ],
        },
        { kind: 'callout', text: 'Check on each lead: Board status, Hot / Warm / Cold, next follow-up, requirement. Goal: New empty, overdue 30 or fewer.' },
      ],
    },
    {
      id: 'team-page',
      eyebrow: 'What your manager sees',
      title: 'The Team page',
      picture: shot('lead-team.png', 'The Team page, At risk now', 1553, 659),
      blocks: [{
        kind: 'points',
        numbered: true,
        items: [
          { lead: 'At risk now:', text: 'leads that are stuck or overdue, and who holds them.' },
          { lead: 'Remind', text: 'nudges the holder. Change holder hands the lead to someone else.' },
          { lead: 'Updating a lead', text: 'takes it off this list.' },
        ],
      }],
    },
    {
      id: 'daily-routine',
      eyebrow: 'Every day',
      title: 'A simple daily routine',
      blocks: [
        {
          kind: 'cards',
          numbered: true,
          items: [
            { title: 'Open My day', text: 'Start with the Next lead.', tag: 'Morning' },
            { title: 'Call or WhatsApp', text: 'The buttons open your phone or WhatsApp.', tag: 'All day' },
            { title: 'Write an update', text: 'Set the next step and follow-up date.', tag: 'Every contact' },
            { title: 'Keep New empty', text: 'Call new leads the same working day.', tag: 'New lead' },
            { title: 'Overdue 30 or fewer', text: 'Clear what is late before you leave.', tag: 'End of day' },
          ],
        },
        { kind: 'text', text: 'Your manager sees stuck and overdue leads on the Team page.' },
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
          { text: 'Open My day first, every morning.' },
          { text: 'Every open lead has a next step and a date.' },
          { text: 'Keep New empty and overdue at 30 or fewer.' },
          { text: 'Fix your old leads once, by hand.' },
          { text: 'Won? Mark Converted, then start the PI in Order Management.' },
        ],
      }],
    },
  ],
}

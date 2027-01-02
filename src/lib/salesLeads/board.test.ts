/**
 * Sales, Lead Board: the rules My day, the board and the lead panel share.
 *
 * Run:
 *   npm run test:file -- src/lib/salesLeads/board.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { istAddDays } from '@/lib/istDate'
import {
  activityTag, bigQuantity, BOQ_STEP, boqFollowUp, CONTACT_ROLES, roleLabel, checklistFor, nameWithoutPhone, countryOf, DEAD_REASONS, dueAfterUpdate, dueOf, flagOf, followUpChoices, isSunday, lastLabel, lastOf, marketLabel, nextStepOf, nextWorkingDay, parseValue,
  PATH_STAGES, QUICK_NOTES, quickMessages, rankMyDay, stageLabel, STAGES, URGENT, urgentText, valueLabel, whatsAppLink, whyFirst,
} from './board'
import { dayHeading, dayShort, istDayOf, timeLabel } from './format'

// The update box and the follow-up date (owner, 2026-11-13; migration 20270703000100).
describe('the next working day', () => {
  test('Monday to Saturday are working days: only a Sunday is skipped, as in the database', () => {
    const COMMENTS = readFileSync(join(process.cwd(), 'supabase/migrations/20270703000100_sales_comments_and_due_dates.sql'), 'utf8')
    assert.equal(nextWorkingDay('2026-11-12'), '2026-11-13', 'Thursday to Friday')
    assert.equal(nextWorkingDay('2026-11-13'), '2026-11-14', 'Friday to Saturday')
    assert.equal(nextWorkingDay('2026-11-14'), '2026-11-16', 'Saturday to Monday')
    assert.equal(nextWorkingDay('2026-11-15'), '2026-11-16', 'Sunday to Monday')
    assert.equal(nextWorkingDay('2026-12-31'), '2027-01-01', 'across a year')
    assert.ok(COMMENTS.includes("when 7 then p_from + 2 else p_from + 1 end"))
  })
  test('the choices are the next working day, 3 days and a week; a Sunday is named', () => {
    assert.deepEqual(followUpChoices('2026-11-14'), [
      { date: '2026-11-16', why: 'Next working day' }, { date: '2026-11-17', why: 'In 3 days' }, { date: '2026-11-21', why: 'In a week' },
    ])
    assert.equal(isSunday('2026-11-15'), true)
    assert.equal(isSunday('2026-11-16'), false)
  })
})

describe('a name with the number typed into it', () => {
  test('the lead\'s own number is left out of the name shown; anything else stays', () => {
    assert.equal(nameWithoutPhone('Sanjay Narikar 9202473996', '+919202473996'), 'Sanjay Narikar')
    assert.equal(nameWithoutPhone('Sanjay Narikar - +91 92024 73996', '+919202473996'), 'Sanjay Narikar')
    assert.equal(nameWithoutPhone('9202473996', '+919202473996'), null, 'only the number: the number is the title')
    assert.equal(nameWithoutPhone('Hotel 2000 Rooms', '+919202473996'), 'Hotel 2000 Rooms')
    assert.equal(nameWithoutPhone('Ravi 9811122233', '+919202473996'), 'Ravi 9811122233', 'another number is not touched')
    assert.equal(nameWithoutPhone(null, '+919202473996'), null)
  })
})

describe('the quick notes', () => {
  test('at most five, and only the three the database knows carry a tag', () => {
    assert.ok(QUICK_NOTES.length <= 5)
    assert.deepEqual(QUICK_NOTES.filter(n => n.tag).map(n => n.tag), ['not_responding', 'quotation', 'boq'])
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270815000000_lead_contact_role_and_boq.sql'), 'utf8')
    assert.ok(sql.includes("p_tag not in ('not_responding', 'quotation', 'boq')"))
    assert.ok(sql.includes("when 'boq' then 'Waiting for BOQ / drawings'") && sql.includes(`'${BOQ_STEP}'`))
  })
  test('Waiting for BOQ: the follow-up is 3 days on and a Sunday becomes Monday (the database does the same); its entries carry a tag', () => {
    assert.equal(boqFollowUp('2026-11-19'), '2026-11-23', 'Thursday + 3 is a Sunday')
    assert.equal(boqFollowUp('2026-11-20'), '2026-11-23', 'Friday + 3 is Monday')
    assert.equal(boqFollowUp('2026-11-21'), '2026-11-24')
    assert.equal(boqFollowUp('2026-12-30'), '2027-01-02', 'across a year')
    assert.deepEqual(activityTag({ kind: 'note', outcome: 'note', next_step: BOQ_STEP }), { label: 'Waiting for BOQ', tone: 'plain' })
    assert.equal(activityTag({ kind: 'note', outcome: 'note', next_step: 'Follow up' }), null)
    assert.equal(activityTag({ kind: 'note', outcome: 'note' }), null)
  })
  test('the contact roles are the five a quotation\'s client type uses, with plain labels', () => {
    const quotes = readFileSync(join(process.cwd(), 'src/lib/quotations/api.ts'), 'utf8')
    for (const r of CONTACT_ROLES) assert.ok(quotes.includes(`['${r.value}', `), r.value)
    assert.equal(CONTACT_ROLES.length, 5)
    assert.equal(roleLabel('architect'), 'Architect'); assert.equal(roleLabel('fnb_consultant'), 'F&B consultant')
    assert.equal(roleLabel(null), null); assert.equal(roleLabel('plumber'), null)
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270815000000_lead_contact_role_and_boq.sql'), 'utf8')
    for (const r of CONTACT_ROLES) assert.ok(sql.includes(`'${r.value}'`), 'the database check names ' + r.value)
  })
  test('a comment with no quick note is a contact: an unknown tag never reads as "not responding"', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20270703000100_sales_comments_and_due_dates.sql'), 'utf8')
    assert.ok(sql.includes("v_not_responding boolean := coalesce(p_tag = 'not_responding', false);"))
  })
})

describe('the activity feed', () => {
  test('an entry is tagged by what it means, and a plain update has no tag', () => {
    assert.equal(activityTag({ kind: 'note', outcome: 'note' }), null)
    assert.deepEqual(activityTag({ kind: 'note', outcome: 'no_answer' }), { label: 'Not responding', tone: 'no' })
    assert.deepEqual(activityTag({ kind: 'call', outcome: 'no_answer' }), { label: 'Not responding', tone: 'no' })
    assert.deepEqual(activityTag({ kind: 'quotation', outcome: 'sent' }), { label: 'Shared quotation', tone: 'quote' })
    assert.deepEqual(activityTag({ kind: 'meeting', outcome: 'interested' }), { label: 'Meeting · Interested', tone: 'plain' })
  })
  test('days are India days, headed Today, Yesterday, then the weekday and date', () => {
    assert.equal(istDayOf('2026-11-13T19:00:00Z'), '2026-11-14', '00:30 in India is the next day')
    assert.equal(timeLabel('2026-11-14T05:15:00Z'), '10:45 am')
    assert.equal(dayHeading('2026-11-14', '2026-11-14'), 'Today')
    assert.equal(dayHeading('2026-11-13', '2026-11-14'), 'Yesterday')
    assert.equal(dayHeading('2026-11-12', '2026-11-14'), 'Thursday, 12 November')
    assert.equal(dayHeading('2025-12-30', '2026-11-14'), 'Tuesday, 30 December 2025')
    assert.equal(dayShort('2026-11-16'), 'Mon 16 Nov')
  })
  test('the last touch of an update reads "Last update"', () => {
    assert.equal(lastLabel({ last_activity_at: '2026-11-03T05:00:00Z', last_kind: 'note' }, TODAY), 'Last update today')
  })
})

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const MIGRATION = read('supabase/migrations/20270525000000_sales_lead_board.sql') + read('supabase/migrations/20270526000100_sales_go_live.sql')
  + read('supabase/migrations/20270710000000_sales_visit_meeting_stage.sql')

const TODAY = '2026-11-03'
const NOW = Date.parse('2026-11-03T06:00:00Z')
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString()

const base = {
  stage: 'under_process', stuck: false, first_attempt_at: hoursAgo(100) as string | null, assigned_at: hoursAgo(200), last_activity_at: hoursAgo(100) as string | null,
  temperature: 'warm', expected_value_paise: null as number | null, next_due_on: TODAY as string | null, enquired_again_at: null as string | null,
}

describe('the words stay in step with the database', () => {
  test('every stage and every dead reason is one the database accepts', () => {
    for (const s of STAGES) assert.ok(MIGRATION.includes(`'${s.key}'`), s.key)
    for (const r of DEAD_REASONS) assert.ok(MIGRATION.includes(`'${r.value}'`), r.value)
  })
})

describe('the Big quantity tag', () => {
  test('the website form\'s top quantity choice, as the capture writes it, and nothing else', () => {
    assert.equal(bigQuantity({ requirement: 'Chairs\nQuantity: Above 100+\nForm: Contact (https://bestofexports.com/)' }), true)
    assert.equal(bigQuantity({ requirement: 'Quantity: 50-100' }), false)
    assert.equal(bigQuantity({ requirement: 'Above 100 chairs' }), false)
    assert.equal(bigQuantity({ requirement: null }), false)
  })
})

describe('when the next step is due', () => {
  test('past, today, tomorrow and later read in words', () => {
    assert.deepEqual(dueOf({ stage: 'new', next_due_on: '2026-10-28' }, TODAY), { label: 'Overdue 6 d', tone: 'over' })
    assert.deepEqual(dueOf({ stage: 'new', next_due_on: TODAY }, TODAY), { label: 'Today', tone: 'today' })
    assert.deepEqual(dueOf({ stage: 'new', next_due_on: '2026-11-04' }, TODAY), { label: 'Tomorrow', tone: 'plain' })
    assert.deepEqual(dueOf({ stage: 'new', next_due_on: '2026-11-10' }, TODAY), { label: '10 Nov', tone: 'plain' })
  })
  test('a parked lead has no deadline until its day comes', () => {
    assert.equal(dueOf({ stage: 'follow_up_later', next_due_on: '2026-12-01' }, TODAY).label, 'Wakes 1 Dec')
    assert.equal(dueOf({ stage: 'follow_up_later', next_due_on: TODAY }, TODAY).label, 'Today')
    assert.equal(dueOf({ stage: 'follow_up_later', next_due_on: '2026-11-01' }, TODAY).tone, 'over')
  })
  test('a closed lead says how it ended', () => {
    assert.equal(dueOf({ stage: 'converted', next_due_on: null }, TODAY).label, 'Converted')
    assert.equal(dueOf({ stage: 'dead', next_due_on: null, dead_reason: 'price_too_high' }, TODAY).label, 'Price too high')
  })
})

// The popup's next-step banner (owner, 2026-11-14, "B + C") says what dueOf says, with the day counts it needs.
describe('the next-step banner', () => {
  test('late, today, tomorrow, later and no date', () => {
    assert.deepEqual(nextStepOf({ stage: 'new', next_due_on: '2026-10-28' }, TODAY), { kind: 'over', date: '2026-10-28', days: 6 })
    assert.deepEqual(nextStepOf({ stage: 'new', next_due_on: TODAY }, TODAY), { kind: 'today', date: TODAY })
    assert.deepEqual(nextStepOf({ stage: 'new', next_due_on: '2026-11-04' }, TODAY), { kind: 'soon', date: '2026-11-04', days: 1 })
    assert.deepEqual(nextStepOf({ stage: 'potential', next_due_on: '2026-11-10' }, TODAY), { kind: 'soon', date: '2026-11-10', days: 7 })
    assert.deepEqual(nextStepOf({ stage: 'new', next_due_on: null }, TODAY), { kind: 'none' })
  })
  test('a parked lead has no deadline until its day comes', () => {
    assert.deepEqual(nextStepOf({ stage: 'follow_up_later', next_due_on: '2026-12-01' }, TODAY), { kind: 'wakes', date: '2026-12-01' })
    assert.deepEqual(nextStepOf({ stage: 'follow_up_later', next_due_on: TODAY }, TODAY), { kind: 'today', date: TODAY })
    assert.equal(nextStepOf({ stage: 'follow_up_later', next_due_on: '2026-11-01' }, TODAY).kind, 'over')
  })
  test('a converted or dead lead has no next step, even with a date left on it', () => {
    assert.deepEqual(nextStepOf({ stage: 'converted', next_due_on: null }, TODAY), { kind: 'closed' })
    assert.deepEqual(nextStepOf({ stage: 'dead', next_due_on: '2026-10-01', dead_reason: 'price_too_high' }, TODAY), { kind: 'closed' })
  })
  test('for every stage and date it agrees with dueOf, so the banner and the board never say different things', () => {
    const stages = ['new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead']
    for (const stage of stages) {
      for (const next_due_on of [null, '2026-10-28', TODAY, '2026-11-04', '2026-12-01']) {
        const lead = { stage, next_due_on }
        const due = dueOf(lead, TODAY)
        const expected = stage === 'converted' || stage === 'dead' ? 'closed'
          : due.label === 'No date' ? 'none'
          : due.label.startsWith('Wakes') ? 'wakes'
          : due.tone === 'over' ? 'over'
          : due.tone === 'today' ? 'today'
          : 'soon'
        assert.equal(nextStepOf(lead, TODAY).kind, expected, `${stage} ${next_due_on}`)
      }
    }
  })
})

describe('the warning on a card', () => {
  test('a lead nobody has tried counts up from allotment', () => {
    const lead = { ...base, stage: 'new', first_attempt_at: null, last_activity_at: null }
    assert.deepEqual(flagOf({ ...lead, assigned_at: hoursAgo(0.5) }, NOW), { kind: 'waiting', label: 'Waiting 30 min', red: false })
    assert.deepEqual(flagOf({ ...lead, assigned_at: hoursAgo(5) }, NOW), { kind: 'waiting', label: 'Waiting 5 h', red: false })
    assert.deepEqual(flagOf({ ...lead, assigned_at: hoursAgo(50), stuck: true }, NOW), { kind: 'waiting', label: 'Waiting 2 d', red: true })
  })
  test('anything else speaks up only when the database says it is stuck', () => {
    assert.equal(flagOf(base, NOW), null)
    assert.deepEqual(flagOf({ ...base, stuck: true, last_activity_at: hoursAgo(240) }, NOW), { kind: 'stuck', label: 'Stuck 10 d', red: true })
  })
  test('a parked or closed lead never warns', () => {
    for (const stage of ['follow_up_later', 'converted', 'dead']) assert.equal(flagOf({ ...base, stage, stuck: true, first_attempt_at: null }, NOW), null)
  })
})

describe('the order of My day', () => {
  const lead = (id: string, over: Partial<typeof base>) => ({ ...base, id, ...over })
  test('uncalled leads first, then Hot, then the biggest value, then the longest overdue', () => {
    const rows = [
      lead('warm-small', { expected_value_paise: 100 }),
      lead('warm-old', { next_due_on: '2026-10-01' }),
      lead('hot-small', { temperature: 'hot', expected_value_paise: 100 }),
      lead('hot-big', { temperature: 'hot', expected_value_paise: 9_000 }),
      lead('cold', { temperature: 'cold' }),
      lead('uncalled-cold', { temperature: 'cold', first_attempt_at: null }),
      lead('uncalled-hot', { temperature: 'hot', first_attempt_at: null }),
    ]
    assert.deepEqual(rankMyDay(rows).map(r => r.id), ['uncalled-hot', 'uncalled-cold', 'hot-big', 'hot-small', 'warm-small', 'warm-old', 'cold'])
  })
  test('what needs somebody now comes before everything, in the order of the six reasons', () => {
    const rows = [lead('uncalled', { first_attempt_at: null }), ...[...URGENT].reverse().map(u => ({ ...lead(u.key, {}), urgent: u.key }))]
    assert.deepEqual(rankMyDay(rows).map(r => r.id), ['again', 'new', 'opened', 'negotiation', 'hot', 'no_answer', 'uncalled'])
  })
  test('the reason says how long it has been', () => {
    const say = (urgent: typeof URGENT[number]['key'], over: object = {}) =>
      urgentText({ ...base, received_on: TODAY, no_answer_streak: 4, next_due_on: istAddDays(TODAY, -9), ...over, urgent }, TODAY, NOW)
    assert.equal(say('hot'), 'Hot and 9 days late')
    assert.equal(say('hot', { next_due_on: istAddDays(TODAY, -1) }), 'Hot and 1 day late')
    assert.equal(say('no_answer'), 'No answer 4 times, 9 days late')
    assert.equal(say('new', { assigned_at: hoursAgo(5.5) }), 'New lead, not tried for 5 hours')
    assert.equal(say('new', { assigned_at: hoursAgo(1), received_on: istAddDays(TODAY, -8) }), 'New lead, not tried for 8 days')
    assert.equal(say('negotiation', { last_activity_at: hoursAgo(24 * 5 + 2) }), 'In Negotiation, silent for 5 days')
  })
  test('the database has the same six reasons in the same order', () => {
    const sql = readFileSync('supabase/migrations/20271103000000_sales_needs_you_now.sql', 'utf8')
    const body = sql.slice(sql.indexOf('function public.sales_lead_urgent('), sql.indexOf('function public.sales_urgent_summary('))
    assert.deepEqual([...body.matchAll(/return '([a-z_]+)'/g)].map(m => m[1]), URGENT.map(u => u.key))
  })
  test('does not disturb the list it was given', () => {
    const rows = [lead('a', {}), lead('b', { temperature: 'hot' })]
    rankMyDay(rows)
    assert.equal(rows[0].id, 'a')
  })
  test('the card says why a lead is on top', () => {
    assert.equal(whyFirst({ ...base, first_attempt_at: null, last_activity_at: null }, TODAY), 'New lead, nobody has called yet')
    assert.equal(whyFirst({ ...base, enquired_again_at: hoursAgo(1), last_activity_at: null }, TODAY), 'Came back with a new enquiry')
    assert.equal(whyFirst({ ...base, temperature: 'hot', next_due_on: '2026-11-01' }, TODAY), 'Hot and overdue')
    assert.equal(whyFirst({ ...base, temperature: 'hot' }, TODAY), 'Hot, due today')
    assert.equal(whyFirst({ ...base, next_due_on: '2026-11-01' }, TODAY), 'Overdue')
    assert.equal(whyFirst(base, TODAY), 'Due today')
  })
})

describe('the stage checklist', () => {
  const lead = { stage: 'visit_meeting', first_contact_at: null as string | null, requirement: null as string | null, quantity: null as string | null, timeline: null as string | null, expected_value_paise: null as number | null }
  test('asks for what the database asks for', () => {
    assert.deepEqual(checklistFor({ ...lead, stage: 'new' })?.items.map(i => i.fact), ['contact'])
    assert.equal(checklistFor({ ...lead, stage: 'under_process' }), null, 'Visit / Meeting asks for nothing first')
    assert.deepEqual(checklistFor(lead)?.items.map(i => i.fact), ['requirement'], 'Potential Clients asks for the requirement only (20270728000100)')
    assert.deepEqual(checklistFor({ ...lead, stage: 'potential' })?.items.map(i => i.fact), ['value'], 'Negotiation asks for the value only (20271052000000)')
  })
  test('the owner\'s stages, in the owner\'s order (2026-11-13)', () => {
    assert.deepEqual(PATH_STAGES.map(stageLabel), ['New', 'Under Process', 'Visit / Meeting', 'Potential Clients', 'Negotiation'])
    assert.deepEqual(STAGES.map(x => x.key), ['new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead'])
    const sql = read('supabase/migrations/20270710000000_sales_visit_meeting_stage.sql')
    assert.ok(sql.includes("'new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later', 'converted', 'dead'"))
  })
  test('counts what is left', () => {
    assert.equal(checklistFor(lead)?.left, 1)
    assert.equal(checklistFor({ ...lead, requirement: 'Chairs' })?.left, 0, 'the project value is not asked for Potential Clients')
    const check = checklistFor({ ...lead, stage: 'potential', expected_value_paise: 1_40_00_000 })
    assert.equal(check?.left, 0)
    assert.equal(check?.items[0].value, '₹ 1.4 L')
  })
  test('the last steps have no checklist', () => {
    for (const stage of ['negotiation', 'follow_up_later', 'converted', 'dead']) assert.equal(checklistFor({ ...lead, stage }), null)
  })
})

describe('money', () => {
  test('reads the Indian way', () => {
    assert.equal(valueLabel(14_00_000 * 100), '₹ 14 L')
    assert.equal(valueLabel(9_50_000 * 100), '₹ 9.5 L')
    assert.equal(valueLabel(14_00_00_000 * 100), '₹ 14 Cr')
    assert.equal(valueLabel(85_000 * 100), '₹ 85,000')
  })
  test('takes what a person types', () => {
    assert.equal(parseValue('14,00,000'), 14_00_000 * 100)
    assert.equal(parseValue('14 L'), 14_00_000 * 100)
    assert.equal(parseValue('₹ 1.5 cr'), 1_50_00_000 * 100)
    assert.equal(parseValue('85000'), 85_000 * 100)
    for (const bad of ['', 'soon', '12 lakh chairs']) assert.equal(parseValue(bad), null)
  })
})

describe('Domestic and Export', () => {
  test('the country comes from the number', () => {
    assert.equal(countryOf('+971501234482'), 'UAE')
    assert.equal(countryOf('+254724000681'), 'Kenya')
    assert.equal(countryOf('+14155550132'), 'USA / Canada')
    assert.equal(countryOf('+8613800000000'), null)
    assert.equal(marketLabel({ market: 'export', phone: '+971501234482' }), 'Export · UAE')
    assert.equal(marketLabel({ market: 'export', phone: '+8613800000000' }), 'Export')
    assert.equal(marketLabel({ market: 'domestic', phone: '+919876543210' }), 'Domestic')
  })
})

describe('the last touch', () => {
  test('reads in words', () => {
    assert.equal(lastLabel({ last_activity_at: null, last_kind: null }, TODAY), 'No contact yet')
    assert.equal(lastLabel({ last_activity_at: '2026-11-03T01:00:00Z', last_kind: 'call' }, TODAY), 'Last call today')
    assert.equal(lastLabel({ last_activity_at: '2026-11-02T01:00:00Z', last_kind: 'whatsapp' }, TODAY), 'Last whatsapp yesterday')
    assert.equal(lastLabel({ last_activity_at: '2026-10-24T01:00:00Z', last_kind: 'meeting' }, TODAY), 'Last meeting 10 d ago')
  })
  // The status strip of the lead popup (owner, 2026-11-15) says how long ago, which day and what it was, in three parts.
  test('the popup strip gets it in parts: how long ago, the day, and what it was', () => {
    assert.deepEqual(lastOf({ last_activity_at: null, last_kind: null }, TODAY), { ago: 'No contact yet', day: null, kind: '' })
    assert.deepEqual(lastOf({ last_activity_at: '2026-11-03T01:00:00Z', last_kind: 'call' }, TODAY), { ago: 'Today', day: '2026-11-03', kind: 'Call' })
    assert.deepEqual(lastOf({ last_activity_at: '2026-11-02T01:00:00Z', last_kind: 'note' }, TODAY), { ago: 'Yesterday', day: '2026-11-02', kind: 'Update' })
    assert.deepEqual(lastOf({ last_activity_at: '2025-10-15T12:00:00Z', last_kind: 'note' }, TODAY), { ago: '384 days ago', day: '2025-10-15', kind: 'Update' })
  })
})

// The update box lost its own date (owner, 2026-11-15): the follow-up is changed at the top of the popup.
describe('the follow-up after an update', () => {
  test('a date still ahead stays; a late, due-today or missing one goes to the next working day', () => {
    assert.equal(dueAfterUpdate({ next_due_on: '2026-11-18' }, '2026-11-15'), '2026-11-18')
    assert.equal(dueAfterUpdate({ next_due_on: '2026-11-16' }, '2026-11-15'), '2026-11-16')
    assert.equal(dueAfterUpdate({ next_due_on: '2026-11-15' }, '2026-11-15'), '2026-11-16', 'due today')
    assert.equal(dueAfterUpdate({ next_due_on: '2026-11-03' }, '2026-11-15'), '2026-11-16', 'late')
    assert.equal(dueAfterUpdate({ next_due_on: null }, '2026-11-14'), '2026-11-16', 'none, from a Saturday')
  })
  test('the first quick note reads "Not responding" and still saves "Client not responding." with the not_responding tag', () => {
    assert.equal(QUICK_NOTES[0].label, 'Not responding')
    assert.equal(QUICK_NOTES[0].text, 'Client not responding.')
    assert.equal(QUICK_NOTES[0].tag, 'not_responding')
  })
})

describe('WhatsApp', () => {
  test('the link fills the message in and sends nothing', () => {
    const link = whatsAppLink('+919812340917', 'Hello, this is Ashok')
    assert.equal(link, 'https://wa.me/919812340917?text=Hello%2C%20this%20is%20Ashok')
    assert.equal(whatsAppLink('+919812340917'), 'https://wa.me/919812340917')
  })
  test('the messages carry the first name of the person sending them', () => {
    assert.ok(quickMessages('Ashok Kumar')[0].text.startsWith('Hello, this is Ashok from Best of Exports'))
    assert.equal(quickMessages('Ashok').length, 3)
  })
})

describe('the rules that must not be undone', () => {
  test('an open allotted lead cannot exist without a next step', () => {
    assert.match(MIGRATION, /sales_leads_open_has_next_step check/)
  })
  test('the Lead Master follows the same visibility rule as the board', () => {
    assert.match(MIGRATION, /drop policy sales_leads_read/)
    assert.match(MIGRATION, /create or replace function public\.sales_leads_page/)
    assert.match(MIGRATION, /create or replace function public\.get_sales_lead/)
  })
  test('nothing on the board depends on dragging alone', () => {
    const board = read('src/components/salesLeads/BoardScreen.tsx')
    assert.match(board, /draggable=/)
    // A card has no Move button (owner, 2026-11-14): the way to move a lead without dragging is the popup's Board status menu.
    const panel = read('src/components/salesLeads/WorkPanel.tsx')
    assert.match(panel, /work\.moveTo\(lead, stage\)/)
    assert.match(panel, /aria-haspopup="menu"/)
  })
})

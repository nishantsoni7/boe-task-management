import { type LeadRead, readOf, scoreRank } from './score'
import { istAddDays } from '@/lib/istDate'

// Sales, Lead Board: the words and the small rules My day, the board and the lead panel share. The database is the
// authority on what may happen (20270525000000_sales_lead_board.sql); nothing here decides that.

// The owner's names and order (2026-11-13). Visit / Meeting is new (20270710000000); the keys of the others never change.
export const STAGES = [
  { key: 'new', label: 'New' },
  { key: 'under_process', label: 'Under Process' },
  { key: 'visit_meeting', label: 'Visit / Meeting' },
  { key: 'potential', label: 'Potential Clients' },
  { key: 'negotiation', label: 'Negotiation' },
  { key: 'follow_up_later', label: 'Follow up later' },
  { key: 'converted', label: 'Converted' },
  { key: 'dead', label: 'Dead' },
] as const

export type Stage = typeof STAGES[number]['key']
export const STAGE_KEYS: readonly Stage[] = STAGES.map(s => s.key)
export const stageLabel = (stage: string) => STAGES.find(s => s.key === stage)?.label ?? stage

/** The columns of the board. Converted and Dead are the two ways out, drawn apart. */
export const BOARD_STAGES: readonly Stage[] = ['new', 'under_process', 'visit_meeting', 'potential', 'negotiation', 'follow_up_later']
/** The steps of a sale, in order: the stage bar of the lead popup. Follow up later, Converted and Dead sit beside it. */
export const PATH_STAGES: readonly Stage[] = ['new', 'under_process', 'visit_meeting', 'potential', 'negotiation']

/** One line telling the salesperson what this stage is for. */
export const STAGE_GUIDE: Partial<Record<Stage, string>> = {
  new: 'Call within the hour. Find out what they need.',
  under_process: 'Find out what they need, how much, and for which project.',
  visit_meeting: 'Meet them, or have them visit. Take the requirement and the quantity.',
  potential: 'Send the quotation. Confirm the budget and when they need it.',
  negotiation: 'Agree the price and delivery. Find out who signs off.',
}

export const NEXT_STAGE: Partial<Record<Stage, Stage>> = {
  new: 'under_process', under_process: 'visit_meeting', visit_meeting: 'potential', potential: 'negotiation',
}

export const TEMPERATURES = [
  { value: 'hot', label: 'Hot' },
  { value: 'warm', label: 'Warm' },
  { value: 'cold', label: 'Cold' },
] as const
export type Temperature = typeof TEMPERATURES[number]['value']
export const TEMPERATURE_VALUES: readonly Temperature[] = TEMPERATURES.map(t => t.value)

export const SEGMENTS = [
  { value: 'bulk', label: 'Bulk' },
  { value: 'residential', label: 'Residential' },
  { value: 'reseller', label: 'Reseller' },
] as const
export type Segment = typeof SEGMENTS[number]['value']
export const SEGMENT_VALUES: readonly Segment[] = SEGMENTS.map(t => t.value)

export const CLIENT_TYPES = [
  { value: 'hotel', label: 'Hotel' },
  { value: 'resort', label: 'Resort' },
  { value: 'restaurant', label: 'Restaurant' },
  { value: 'cafe', label: 'Cafe' },
  { value: 'other', label: 'Other' },
] as const
export type ClientType = typeof CLIENT_TYPES[number]['value']

/** Who the contact is (20270815000000): the same five keys as a quotation's client type, so one list serves both. */
export const CONTACT_ROLES = [
  { value: 'property_owner', label: 'Property owner' },
  { value: 'architect', label: 'Architect' },
  { value: 'interior_designer', label: 'Interior designer' },
  { value: 'fnb_consultant', label: 'F&B consultant' },
  { value: 'other', label: 'Other' },
] as const
export type ContactRole = typeof CONTACT_ROLES[number]['value']
export const roleLabel = (role: string | null | undefined) => CONTACT_ROLES.find(r => r.value === role)?.label ?? null

export const MARKETS = [
  { value: 'domestic', label: 'Domestic' },
  { value: 'export', label: 'Export' },
] as const
export const MARKET_VALUES = ['domestic', 'export'] as const

export const KINDS = [
  { value: 'call', label: 'Call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'email', label: 'Email' },
  { value: 'quotation', label: 'Quotation' },
  { value: 'sample', label: 'Sample' },
  // A comment from the update box (20270703000100): "Last update today".
  { value: 'note', label: 'Update' },
] as const
export type ActivityKind = typeof KINDS[number]['value']
export const kindLabel = (kind: string) => KINDS.find(k => k.value === kind)?.label ?? kind

const OUTCOME_WORDS: Record<string, string> = {
  interested: 'Interested', still_deciding: 'Still deciding', call_back: 'Call back', no_answer: 'No answer', sent: 'Sent',
  not_interested: 'Not interested',
}
export const outcomeLabel = (outcome: string) => OUTCOME_WORDS[outcome] ?? outcome

/**
 * The quick notes under the comment box (owner, 2026-11-13: three or four, the things written again and again). A tap
 * fills the text; the person can add to it. Two carry a meaning the database keeps: a try nobody answered, and a quotation
 * that was shared (recorded as a quotation entry). The others are only words.
 */
export type CommentTag = 'not_responding' | 'quotation' | 'boq'
export const QUICK_NOTES: readonly { key: string; label: string; text: string; tag: CommentTag | null }[] = [
  { key: 'not_responding', label: 'Not responding', text: 'Client not responding.', tag: 'not_responding' },
  { key: 'quotation', label: 'Shared quotation', text: 'Shared the quotation.', tag: 'quotation' },
  { key: 'boq', label: 'Waiting for BOQ', text: 'Waiting for the BOQ / drawings from the client.', tag: 'boq' },
  { key: 'catalogue', label: 'Shared catalogue', text: 'Shared the catalogue.', tag: null },
  { key: 'will_get_back', label: 'Client will get back', text: 'Client will get back to us.', tag: null },
]

/**
 * The next working day after `date`. Monday to Saturday are working days (rule 16 of the dossier), so only a Sunday is
 * skipped. The database does the same (sales_next_working_day), and it is what every follow-up date starts as.
 */
export function nextWorkingDay(date: string): string {
  const next = istAddDays(date, 1)
  return isSunday(next) ? istAddDays(date, 2) : next
}

/**
 * A name with the lead's own number taken out of it, for showing only (the stored name is not changed). ClickUp task
 * names were often "Name 9202473996" or "Name - +91 92024 73996". Null when nothing but the number was there.
 */
export function nameWithoutPhone(name: string | null | undefined, phone: string): string | null {
  if (!name) return null
  const own = phone.replace(/\D/g, '').slice(-10)
  if (own.length < 10) return name.trim() || null
  const cleaned = name
    .replace(/\+?\d[\d\s-]{8,}\d/g, run => (run.replace(/\D/g, '').endsWith(own) ? ' ' : run))
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,;:|/-]+|[\s,;:|/-]+$/g, '')
    .trim()
  return cleaned || null
}

export const isSunday =(date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0

/** The dates offered when a follow-up is set or changed; "Pick a date" is the fourth. */
export function followUpChoices(today: string): { date: string; why: string }[] {
  return [
    { date: nextWorkingDay(today), why: 'Next working day' },
    { date: istAddDays(today, 3), why: 'In 3 days' },
    { date: istAddDays(today, 7), why: 'In a week' },
  ]
}

/** What an entry of the activity feed is tagged with, or null when its words say it all. */
export function activityTag(a: { kind: string; outcome: string; next_step?: string | null }): { label: string; tone: 'no' | 'quote' | 'plain' } | null {
  if (a.kind === 'imported') return { label: 'ClickUp', tone: 'plain' }
  if (a.outcome === 'no_answer') return { label: 'Not responding', tone: 'no' }
  if (a.kind === 'quotation') return { label: 'Shared quotation', tone: 'quote' }
  if (a.next_step === BOQ_STEP) return { label: 'Waiting for BOQ', tone: 'plain' }
  if (a.kind === 'note') return null
  // Entries logged before the comment box: "Meeting · Interested".
  return { label: `${kindLabel(a.kind)} · ${outcomeLabel(a.outcome)}`, tone: 'plain' }
}

export const DEAD_REASONS = [
  { value: 'price_too_high', label: 'Price too high' },
  { value: 'chose_another_supplier', label: 'Chose another supplier' },
  { value: 'not_responding', label: 'Not responding' },
  { value: 'quantity_too_small', label: 'Quantity too small for us' },
  { value: 'project_cancelled', label: 'Project cancelled or postponed' },
  { value: 'delivery_time', label: 'Delivery time did not suit' },
  { value: 'retail_enquiry', label: 'Retail enquiry, not our business' },
  { value: 'wrong_number', label: 'Wrong number or spam' },
  { value: 'no_requirement', label: 'No requirement' },
  { value: 'not_relevant', label: 'Not relevant' },
  { value: 'other', label: 'Other (say why)' },
] as const
export type DeadReason = typeof DEAD_REASONS[number]['value']
export const deadReasonLabel = (reason: string | null) => DEAD_REASONS.find(r => r.value === reason)?.label ?? 'Dead'

/** What the database says is still missing before a move forward. */
export type NeededFact = 'contact' | 'requirement' | 'quantity' | 'quotation' | 'value' | 'timeline'
export const FACT_LABELS: Record<NeededFact, string> = {
  // The owner's words (2026-11-13): "approximate Project Value" and "Expected Timeline".
  contact: 'First contact', requirement: 'Requirement', quantity: 'Quantity', quotation: 'Quotation', value: 'Project value (approx.)', timeline: 'Expected timeline',
}
/** The facts a person can type; the other two are things that have to happen, and are logged. */
export const TYPED_FACTS: readonly NeededFact[] = ['requirement', 'quantity', 'value', 'timeline']

/**
 * What move_sales_lead asks before Converted (20270728000100), read from the lead itself, so it is asked BEFORE the PI draft is made
 * and not after. The database still decides: if it asks for more, the same box asks again.
 */
export function convertNeeds(lead: { stage: Stage; first_contact_at: string | null; requirement: string | null; expected_value_paise: number | null }): NeededFact[] {
  const worked = lead.stage === 'under_process' || lead.stage === 'visit_meeting' || lead.stage === 'potential' || lead.stage === 'negotiation'
  return [
    ...(!worked && !lead.first_contact_at ? ['contact' as const] : []),
    ...(lead.requirement === null ? ['requirement' as const] : []),
    ...(lead.expected_value_paise === null ? ['value' as const] : []),
  ]
}
export const FACT_HINTS: Partial<Record<NeededFact, string>> = {
  requirement: 'What do they want?', quantity: 'e.g. 80 chairs, 20 tables', value: 'Roughly, in ₹ (e.g. 8 L)', timeline: 'When do they need it?',
}

type Facts = {
  stage: string
  first_contact_at: string | null
  requirement: string | null
  quantity: string | null
  timeline: string | null
  expected_value_paise: number | null
}

export type CheckItem = { fact: NeededFact; label: string; value: string | null; done: boolean }

/** What this lead needs before its next stage. Null when the next step of the sale has no checklist. */
export function checklistFor(lead: Facts): { to: Stage; items: CheckItem[]; left: number } | null {
  const to = NEXT_STAGE[lead.stage as Stage]
  // Visit / Meeting asks for nothing first (20270710000000).
  if (!to || to === 'visit_meeting') return null
  const item = (fact: NeededFact, value: string | null, done = value !== null): CheckItem => ({ fact, label: FACT_LABELS[fact], value, done })
  const items = to === 'under_process'
    ? [item('contact', lead.first_contact_at ? 'Logged' : null)]
    : to === 'potential'
      // The requirement only: not the quantity (20270711000000), and not the project value (20270728000100), often not known yet.
      ? [item('requirement', lead.requirement)]
      // Negotiation asks for the value only (20271052000000).
      : [item('value', lead.expected_value_paise === null ? null : valueLabel(lead.expected_value_paise))]
  return { to, items, left: items.filter(i => !i.done).length }
}

/** "₹ 14 L", "₹ 1.4 Cr", "₹ 85,000". Whole rupees under a lakh, one decimal at most above it. */
export function valueLabel(paise: number): string {
  const rupees = paise / 100
  const short = (n: number) => String(Math.round(n * 10) / 10)
  if (rupees >= 1_00_00_000) return `₹ ${short(rupees / 1_00_00_000)} Cr`
  if (rupees >= 1_00_000) return `₹ ${short(rupees / 1_00_000)} L`
  return `₹ ${Math.round(rupees).toLocaleString('en-IN')}`
}

/** What a person typed as rupees, as paise. Accepts "14,00,000" and "14 L". Null when it is not an amount. */
export function parseValue(text: string): number | null {
  const m = /^\s*₹?\s*([\d,]*\.?\d+)\s*(l|lakh|lac|cr|crore)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  if (!Number.isFinite(n)) return null
  const unit = (m[2] ?? '').toLowerCase()
  const rupees = unit.startsWith('c') ? n * 1_00_00_000 : unit ? n * 1_00_000 : n
  return Math.round(rupees * 100)
}

// Longest code first: country codes never prefix one another, so the first match is the only match.
const COUNTRIES: readonly (readonly [string, string])[] = [
  ['971', 'UAE'], ['974', 'Qatar'], ['966', 'Saudi Arabia'], ['968', 'Oman'], ['965', 'Kuwait'], ['973', 'Bahrain'],
  ['254', 'Kenya'], ['255', 'Tanzania'], ['256', 'Uganda'], ['234', 'Nigeria'], ['977', 'Nepal'], ['880', 'Bangladesh'],
  ['960', 'Maldives'], ['27', 'South Africa'], ['94', 'Sri Lanka'], ['65', 'Singapore'], ['60', 'Malaysia'], ['66', 'Thailand'],
  ['62', 'Indonesia'], ['61', 'Australia'], ['64', 'New Zealand'], ['44', 'UK'], ['49', 'Germany'], ['33', 'France'],
  ['31', 'Netherlands'], ['34', 'Spain'], ['39', 'Italy'], ['81', 'Japan'], ['1', 'USA / Canada'],
]

export function countryOf(phone: string): string | null {
  const digits = phone.replace(/^\+/, '')
  return COUNTRIES.find(([code]) => digits.startsWith(code))?.[1] ?? null
}

export function marketLabel(lead: { market: string; phone: string }): string {
  if (lead.market !== 'export') return 'Domestic'
  const country = countryOf(lead.phone)
  return country ? `Export · ${country}` : 'Export'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDay = (date: string) => {
  const [, m, d] = date.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export type Tone = 'over' | 'today' | 'plain'

type Dated = { stage: string; next_due_on: string | null; dead_reason?: string | null }

/** When the next step is due, in words. */
export function dueOf(lead: Dated, today: string): { label: string; tone: Tone } {
  if (lead.stage === 'converted') return { label: 'Converted', tone: 'plain' }
  if (lead.stage === 'dead') return { label: deadReasonLabel(lead.dead_reason ?? null), tone: 'plain' }
  if (!lead.next_due_on) return { label: 'No date', tone: 'plain' }
  const days = daysBetween(today, lead.next_due_on)
  // A parked lead has no deadline, only a day it comes back.
  if (lead.stage === 'follow_up_later' && days > 0) return { label: `Wakes ${shortDay(lead.next_due_on)}`, tone: 'plain' }
  if (days < 0) return { label: `Overdue ${-days} d`, tone: 'over' }
  if (days === 0) return { label: 'Today', tone: 'today' }
  if (days === 1) return { label: 'Tomorrow', tone: 'plain' }
  return { label: shortDay(lead.next_due_on), tone: 'plain' }
}

/**
 * What the lead popup's "next step" banner says (owner, 2026-11-14): the cases of `dueOf`, in the same order, with the day
 * counts the banner needs. A converted or dead lead has no next step, so the popup draws no banner for it.
 */
export type NextStep =
  | { kind: 'over'; date: string; days: number }
  | { kind: 'today'; date: string }
  | { kind: 'soon'; date: string; days: number }
  | { kind: 'wakes'; date: string }
  | { kind: 'none' }
  | { kind: 'closed' }

export function nextStepOf(lead: Dated, today: string): NextStep {
  if (lead.stage === 'converted' || lead.stage === 'dead') return { kind: 'closed' }
  if (!lead.next_due_on) return { kind: 'none' }
  const days = daysBetween(today, lead.next_due_on)
  // A parked lead has no deadline, only a day it comes back (as in dueOf).
  if (lead.stage === 'follow_up_later' && days > 0) return { kind: 'wakes', date: lead.next_due_on }
  if (days < 0) return { kind: 'over', date: lead.next_due_on, days: -days }
  if (days === 0) return { kind: 'today', date: lead.next_due_on }
  return { kind: 'soon', date: lead.next_due_on, days }
}

type Clocked = {
  stuck: boolean
  first_attempt_at: string | null
  assigned_at: string | null
  last_activity_at: string | null
  stage: string
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/**
 * The warning beside the date. A new lead nobody has tried counts up from the moment it was allotted, which is the
 * clock the first-response target runs on. Anything else only speaks up when the database says it is stuck.
 */
export function flagOf(lead: Clocked, now: number): { kind: 'waiting' | 'stuck'; label: string; red: boolean } | null {
  if (['converted', 'dead', 'follow_up_later'].includes(lead.stage)) return null
  if (!lead.first_attempt_at && lead.assigned_at) {
    const waited = Math.max(0, now - Date.parse(lead.assigned_at))
    const text = waited < HOUR ? `${Math.floor(waited / 60_000)} min` : waited < DAY ? `${Math.floor(waited / HOUR)} h` : `${Math.floor(waited / DAY)} d`
    return { kind: 'waiting', label: `Waiting ${text}`, red: lead.stuck }
  }
  if (!lead.stuck) return null
  const since = lead.last_activity_at ?? lead.assigned_at
  return { kind: 'stuck', label: since ? `Stuck ${Math.max(1, Math.floor((now - Date.parse(since)) / DAY))} d` : 'Stuck', red: true }
}

/**
 * Why a lead needs somebody now. The database decides which one it is (sales_lead_urgent, 20271103000000, the same six in the same
 * order); this is their order on My day and their words.
 */
export const URGENT = [
  { key: 'again', label: 'Enquired again', sub: 'nobody has replied' },
  { key: 'new', label: 'New, not tried', sub: 'over 4 hours' },
  { key: 'opened', label: 'Opened quotation', sub: 'no follow-up since' },
  { key: 'negotiation', label: 'Negotiation silent', sub: '3 days or more' },
  { key: 'hot', label: 'Hot and late', sub: 'date passed' },
  { key: 'no_answer', label: 'No answer', sub: '3 times, late' },
] as const
export type UrgentKey = typeof URGENT[number]['key']

type Urgent = Clocked & { urgent?: UrgentKey | null; received_on: string; next_due_on: string | null; no_answer_streak: number }

/** The reason in one line, with how long it has been. */
export function urgentText(lead: Urgent, today: string, now: number): string {
  const late = lead.next_due_on ? daysBetween(lead.next_due_on, today) : 0
  const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`
  switch (lead.urgent) {
    case 'again': return 'Enquired again, nobody has replied'
    case 'new': {
      const since = daysBetween(lead.received_on, today)
      if (since > 0) return `New lead, not tried for ${days(since)}`
      const hours = lead.assigned_at ? Math.floor((now - Date.parse(lead.assigned_at)) / HOUR) : 0
      return hours > 1 ? `New lead, not tried for ${hours} hours` : 'New lead, not tried yet'
    }
    case 'opened': return 'Client opened the quotation, no follow-up since'
    case 'negotiation': {
      const last = lead.last_activity_at ?? lead.assigned_at
      return last ? `In Negotiation, silent for ${days(Math.max(3, Math.floor((now - Date.parse(last)) / DAY)))}` : 'In Negotiation, silent'
    }
    case 'hot': return `Hot and ${days(late)} late`
    case 'no_answer': return `No answer ${lead.no_answer_streak} times, ${days(late)} late`
    default: return ''
  }
}

type Ranked = Clocked & { temperature: string; expected_value_paise: number | null; next_due_on: string | null; enquired_again_at: string | null; urgent?: UrgentKey | null; read?: LeadRead | null }

const urgentRank = (l: { urgent?: UrgentKey | null }) => { const at = URGENT.findIndex(u => u.key === l.urgent); return at < 0 ? URGENT.length : at }
const TEMPERATURE_RANK: Record<string, number> = { hot: 0, warm: 1, cold: 2 }
const notTried = (l: Ranked) => !l.first_attempt_at

/** The website form's biggest quantity choice ("Quantity: Above 100+"): worth a tag, though not Premium on its own. */
export const bigQuantity = (l: { requirement: string | null }) => /quantity:\s*above\s*100/i.test(l.requirement ?? '')

/** Enquired again since anybody last worked the lead: the customer is waiting for a call. */
export const cameBack = (l: { enquired_again_at: string | null; last_activity_at: string | null }) =>
  !!l.enquired_again_at && (!l.last_activity_at || l.enquired_again_at > l.last_activity_at)

/** My day's order: what needs somebody now, in the order of URGENT; then a lead that came back, a lead nobody has called, then the best score, then Hot, then the biggest value, then the longest overdue. */
export function rankMyDay<T extends Ranked>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    urgentRank(a) - urgentRank(b)
    || Number(cameBack(b)) - Number(cameBack(a))
    || Number(notTried(b)) - Number(notTried(a))
    || scoreRank(readOf(b)) - scoreRank(readOf(a))
    || (TEMPERATURE_RANK[a.temperature] ?? 3) - (TEMPERATURE_RANK[b.temperature] ?? 3)
    || (b.expected_value_paise ?? 0) - (a.expected_value_paise ?? 0)
    || (a.next_due_on ?? '').localeCompare(b.next_due_on ?? ''))
}

/** The line that says why this lead is on top, so the order never feels random. */
export function whyFirst(lead: Ranked, today: string): string {
  if (cameBack(lead)) return 'Came back with a new enquiry'
  if (notTried(lead)) return 'New lead, nobody has called yet'
  const overdue = !!lead.next_due_on && lead.next_due_on < today
  if (lead.temperature === 'hot') return overdue ? 'Hot and overdue' : 'Hot, due today'
  return overdue ? 'Overdue' : 'Due today'
}

export function lastLabel(lead: { last_activity_at: string | null; last_kind: string | null }, today: string): string {
  if (!lead.last_activity_at) return 'No contact yet'
  const day = lead.last_activity_at.slice(0, 10)
  const days = daysBetween(day, today)
  const what = `Last ${kindLabel(lead.last_kind ?? '').toLowerCase()}`
  return days <= 0 ? `${what} today` : days === 1 ? `${what} yesterday` : `${what} ${days} d ago`
}

/**
 * The last update in parts, for the status strip of the lead popup (owner, 2026-11-15): how long ago in words, the day it was
 * (null when nobody has written on the lead), and what it was ("Update", "Call"). `lastLabel` says the same in one line.
 */
export function lastOf(lead: { last_activity_at: string | null; last_kind: string | null }, today: string): { ago: string; day: string | null; kind: string } {
  if (!lead.last_activity_at) return { ago: 'No contact yet', day: null, kind: '' }
  const day = lead.last_activity_at.slice(0, 10)
  const days = daysBetween(day, today)
  return { ago: days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`, day, kind: kindLabel(lead.last_kind ?? '') }
}

/**
 * Where the follow-up goes when an update is posted (owner, 2026-11-15: the update box no longer has a date of its own, the
 * follow-up is changed at the top of the popup). A date still ahead stays, so one chosen at the top is not undone by the post;
 * a late, due-today or missing one moves to the next working day, as it always did.
 */
export function dueAfterUpdate(lead: { next_due_on: string | null }, today: string): string {
  return lead.next_due_on && lead.next_due_on > today ? lead.next_due_on : nextWorkingDay(today)
}

export const whenFrom = (today: string, days: number) => istAddDays(today, days)

/** The next step the "Waiting for BOQ" quick note sets (20270815000000), and the follow-up it proposes: 3 days on, a Sunday moved to Monday. */
export const BOQ_STEP = 'Waiting for BOQ / drawings'
export function boqFollowUp(today: string): string {
  const d = istAddDays(today, 3)
  return isSunday(d) ? istAddDays(d, 1) : d
}

export function quickMessages(sender: string): { label: string; text: string }[] {
  const me = sender.trim().split(/\s+/)[0] || 'the sales team'
  return [
    { label: 'Catalogue', text: `Hello, this is ${me} from Best of Exports. Here is our hospitality catalogue. Tell me which pieces suit your project and I will share prices.` },
    { label: 'Follow-up', text: `Hello, this is ${me} from Best of Exports, following up on your enquiry. Is this a good time to speak about your project?` },
    { label: 'Quotation reminder', text: `Hello, this is ${me} from Best of Exports. Did you get a chance to review our quotation? Happy to adjust it to your budget.` },
  ]
}

/** Opens WhatsApp with the message filled in. Nothing is sent until the person presses send. */
export const whatsAppLink = (phone: string, text?: string) =>
  `https://wa.me/${phone.replace(/\D/g, '')}${text ? `?text=${encodeURIComponent(text)}` : ''}`

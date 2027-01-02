'use client'

import { Bell, CalendarDays, Clock, Crown, Eye, Flame, Hourglass, Mail, MessageCircle, Phone, PhoneMissed, Snowflake, Sun, TriangleAlert } from 'lucide-react'
import { formatPhone } from '@/lib/exhibitionLeads/phone'
import type { LeadEvent, WorkLead } from '@/lib/salesLeads/api'
import { bigQuantity, cameBack, nameWithoutPhone, dueOf, flagOf, marketLabel, stageLabel, type Temperature, TEMPERATURES, type UrgentKey, urgentText, valueLabel } from '@/lib/salesLeads/board'
import { dayShort, editedFields } from '@/lib/salesLeads/format'
import { readOf } from '@/lib/salesLeads/score'
import { ScoreChip } from './LeadRead'
import { ChatWaiting } from './LeadChat'
import s from './leadBoard.module.css'

// The small pieces of a lead that look the same on My day, the board and the lead panel.

/** The name to show: ClickUp often had the number typed into it ("Sanjay Narikar 9202473996"), so that is left out. */
export const leadTitle = (l: { name?: string | null; phone: string }) => nameWithoutPhone(l.name, l.phone) || formatPhone(l.phone)

const TEMP_STYLE: Record<Temperature, { cls: string; Icon: typeof Flame }> = {
  hot: { cls: s.chipHot, Icon: Flame },
  warm: { cls: s.chipWarm, Icon: Sun },
  cold: { cls: s.chipCold, Icon: Snowflake },
}

export function TempChip({ value }: { value: Temperature }) {
  const { cls, Icon } = TEMP_STYLE[value]
  return <span className={`${s.chip} ${cls}`}><Icon aria-hidden="true" />{TEMPERATURES.find(t => t.value === value)?.label}</span>
}

export function ValueChip({ paise }: { paise: number | null }) {
  return paise ? <span className={s.chip}>{valueLabel(paise)}</span> : null
}

/** Premium, with what made it so ("250 seats"): the client's own words, read by the database. */
export function PremiumChip({ reason }: { reason: string | null | undefined }) {
  return reason ? <span className={`${s.chip} ${s.chipPremium}`} title={`Premium: ${reason}`}><Crown aria-hidden="true" />Premium · {reason}</span> : null
}

export function LeadChips({ lead, now }: { lead: WorkLead; now?: number }) {
  return (
    <div className={s.chips}>
      <ScoreChip read={readOf(lead)} />
      <PremiumChip reason={lead.premium} />
      <TempChip value={lead.temperature} />
      <ValueChip paise={lead.expected_value_paise} />
      {!lead.premium && bigQuantity(lead) && <span className={s.chip}>Big quantity</span>}
      {lead.market === 'export' && <span className={`${s.chip} ${s.chipExport}`}>{marketLabel(lead)}</span>}
      {now !== undefined && <ChatWaiting since={lead.chat_waiting_since} now={now} />}
      {cameBack(lead) && <span className={`${s.chip} ${s.chipAgain}`}><Bell aria-hidden="true" />Enquired again</span>}
    </div>
  )
}

const who = (name: string | null) => <b>{name ?? 'a former colleague'}</b>

// What the WhatsApp capture writes as the detail of "added" and "enquired_again" (capture_sales_chats, 20270609000000).
const FROM_WHATSAPP = /^WhatsApp (chat|ad)/

/** One line of a lead's history, the same in the Lead Master and in the lead panel. */
export function eventLine(e: LeadEvent): React.ReactNode {
  switch (e.kind) {
    case 'added': return e.detail ? <>Came in from the <b>{e.detail}</b></> : 'Added in Lead Master'
    case 'allotted': return <>Allotted to {who(e.to_name)}{e.detail && <> automatically: {e.detail}</>}</>
    case 'reassigned': return <>Moved from {who(e.from_name)} to {who(e.to_name)}{e.detail && <> automatically: {e.detail}</>}</>
    case 'edited': return `Changed ${editedFields(e.detail)}`
    case 'enquired_again': return e.detail && FROM_WHATSAPP.test(e.detail) ? <>Enquired again on the <b>{e.detail}</b></> : 'Enquired again'
    case 'imported': return <>Brought over from ClickUp{e.detail ? <> as <b>{e.detail}</b></> : null}</>
    case 'clickup_status': return <>In ClickUp: <b>{e.detail}</b></>
    case 'moved': {
      const [from, to] = (e.detail ?? '').split('>')
      return <>Moved from <b>{stageLabel(from)}</b> to <b>{stageLabel(to)}</b></>
    }
    // change_sales_lead_due writes "old>new" (old is empty for a lead that had no date).
    case 'due_changed': {
      const [from, to] = (e.detail ?? '').split('>')
      return <>Follow-up {from ? <>moved from <b>{dayShort(from)}</b> to </> : 'set to '}<b>{dayShort(to ?? '')}</b></>
    }
    default: return e.detail ?? e.kind
  }
}

// The website capture, the WhatsApp capture ("WhatsApp chat", "WhatsApp ad: <headline>"), and the allotment rule (whose
// allot lines alone carry a reason), act with nobody behind them. So does 20270710000000's one-off move of the ClickUp
// Important Bulk / Bulk leads to Potential Clients.
const byItself = (e: LeadEvent) =>
  e.detail === 'website form' || FROM_WHATSAPP.test(e.detail ?? '') || (!!e.detail && (e.kind === 'allotted' || e.kind === 'reassigned'))
  || (e.kind === 'moved' && e.detail === 'under_process>potential')

/** Who did it. ClickUp's own entries say so instead of naming a former colleague. */
export const eventBy = (e: LeadEvent) =>
  e.kind === 'clickup_status' ? 'From ClickUp' : e.actor_name ?? (byItself(e) ? 'Automatically' : 'A former colleague')

export function StepIcon({ step }: { step: string }) {
  if (/^WhatsApp/i.test(step)) return <MessageCircle aria-hidden="true" />
  if (/^Email/i.test(step)) return <Mail aria-hidden="true" />
  if (/^Meeting/i.test(step)) return <CalendarDays aria-hidden="true" />
  return <Phone aria-hidden="true" />
}

export function StepLine({ step, children }: { step: string | null; children?: React.ReactNode }) {
  if (!step) return null
  return <div className={s.step}><StepIcon step={step} /><span className={s.stepText}>{step}</span>{children}</div>
}

export function Due({ lead, today, plain = false }: { lead: WorkLead; today: string; plain?: boolean }) {
  const d = dueOf(lead, today)
  const tone = d.tone === 'over' ? ` ${s.dueOver}` : d.tone === 'today' ? ` ${s.dueToday}` : ''
  return <span className={`${s.due}${tone}`}>{!plain && <Clock aria-hidden="true" />}{d.label}</span>
}

export const URGENT_ICONS: Record<UrgentKey, typeof Flame> = {
  again: Bell, new: Hourglass, opened: Eye, negotiation: MessageCircle, hot: Flame, no_answer: PhoneMissed,
}
const NOT_LATE: readonly UrgentKey[] = ['again', 'new', 'opened']

/** Why this lead needs somebody now: the same line on My day and on the Team page. */
export function UrgentWhy({ lead, today, now }: { lead: WorkLead; today: string; now: number }) {
  if (!lead.urgent) return null
  const Icon = URGENT_ICONS[lead.urgent]
  return <span className={`${s.why}${NOT_LATE.includes(lead.urgent) ? ` ${s.whyAmber}` : ''}`}><Icon aria-hidden="true" />{urgentText(lead, today, now)}</span>
}

export function Flag({ lead, now, plain = false }: { lead: WorkLead; now: number; plain?: boolean }) {
  const f = flagOf(lead, now)
  if (!f) return null
  const Icon = f.kind === 'waiting' ? Hourglass : TriangleAlert
  return <span className={`${s.flag}${f.red ? ` ${s.flagRed}` : ''}`}>{!plain && <Icon aria-hidden="true" />}{f.label}</span>
}

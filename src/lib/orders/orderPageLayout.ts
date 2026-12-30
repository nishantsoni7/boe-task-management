// WHAT THE ORDER PAGE SAYS, AND IN HOW MANY LINES (owner, 29 Dec 2026: "compact and crisp").
// Pure and display-only: it words and groups values the page already holds and decides nothing.

import type { OrderAttentionItem } from './orderWorkspace'
import type { OrderInternalDetailRow } from './orderInternalDetailsView'
import type { ChainHolder, PersistedOperationsHandoff } from './operationsHandoff'

// ── The header's "Needs attention" lines ─────────────────────────────────────

const MISSING: Partial<Record<OrderAttentionItem['key'], string>> = {
  due_date: 'due date', salesperson: 'salesperson', lead_source: 'lead source',
}
/** Said elsewhere at the top: the facts line (late, ERP) or the PI changes card. */
const SAID_ELSEWHERE = new Set<OrderAttentionItem['key']>(['overdue', 'production', 'pi_revision', 'operations_review'])

/** Every missing detail in one sentence, then one line per other problem. `held`: production is on hold for the advance. */
export function headerNeeds(items: readonly OrderAttentionItem[], held: boolean): { key: string; text: string }[] {
  const missing = items.flatMap(i => MISSING[i.key] ?? [])
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]
  const lines = list ? [{ key: 'missing', text: `${list[0].toUpperCase()}${list.slice(1)} ${missing.length > 1 ? 'are' : 'is'} not set.` }] : []
  for (const i of items) {
    // A short advance is red on the facts line and explained in Payment; only a hold is repeated here.
    if (MISSING[i.key] || SAID_ELSEWHERE.has(i.key) || (i.key === 'advance_below' && !held)) continue
    lines.push({ key: i.key, text: i.title && i.detail ? `${i.title}. ${i.detail}` : i.label })
  }
  return lines
}

// ── The PI changes card ──────────────────────────────────────────────────────

/** The newest version Operations accepted and did not take back, or null. */
export function lastAcceptedVersion(handoffs: readonly PersistedOperationsHandoff[]): number | null {
  const accepted = handoffs.filter(h => h.accepted_at !== null && h.acceptance_withdrawn_at === null).map(h => h.version_number)
  return accepted.length > 0 ? Math.max(...accepted) : null
}

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/** "With Operations, 4 days". */
export function heldByLabel(holder: ChainHolder | null, sinceIso: string, now = new Date()): string {
  const who = holder === 'sales' ? 'With Sales' : holder === 'coordinator' ? 'With the approver' : 'With Operations'
  const days = daysBetween(istDay(sinceIso), istDay(now.toISOString()))
  return days <= 0 ? `${who}, today` : `${who}, ${days} day${days === 1 ? '' : 's'}`
}

/** "₹8,00,000.00" reads "₹8,00,000"; real paise are never dropped. */
export const withoutZeroPaise = (money: string) => money.replace(/\.00$/, '')

// ── Payment ──────────────────────────────────────────────────────────────────

/** Where the bar's parts end, as percentages of the Order value (GST included), or null when it has none. */
export function paymentBar(input: { orderValue: string | null; verified: string; awaiting: string; required: number | string | null }):
  { verified: number; awaiting: number; advance: number | null } | null {
  const total = Number(input.orderValue)
  if (!(total > 0)) return null
  const share = (v: number | string) => Math.min(100, Math.max(0, (Number(v) / total) * 100))
  const verified = share(input.verified)
  const required = Number(input.required)
  return {
    verified,
    awaiting: Math.min(100 - verified, share(input.awaiting)),
    advance: input.required !== null && required > 0 && required <= total ? share(required) : null,
  }
}

// ── Terms ────────────────────────────────────────────────────────────────────

const SHORT_LABEL: Partial<Record<OrderInternalDetailRow['key'], string>> = {
  fabric_responsibility: 'Fabric', billing_percentage: 'Bill and cash', middleman_commission: 'Middleman',
}

/** The PI's terms with the middleman on ONE line; payment terms are the Payment card's. "Restricted" is never softened. */
export function orderTermRows(rows: readonly OrderInternalDetailRow[]): OrderInternalDetailRow[] {
  const name = rows.find(r => r.key === 'middleman_name')
  return rows.filter(r => r.key !== 'middleman_name' && r.key !== 'payment_terms').map(r => {
    const label = SHORT_LABEL[r.key] ?? r.label
    if (r.key === 'billing_percentage') return { ...r, label, value: r.value.replace(' · Cash', ', cash') }
    if (r.key !== 'middleman_commission') return { ...r, label }
    if (r.value === 'No') return { ...r, label, value: 'None' }
    return { ...r, label, value: name && !name.muted ? `${name.value}, ${r.value}` : r.value }
  })
}

// ── Activity ─────────────────────────────────────────────────────────────────

export type ActivityTone = 'green' | 'blue' | 'amber' | 'neutral'

/** Green: approved or verified. Blue: sent or added. Amber: withdrawn, refused or removed. */
export function activityTone(label: string): ActivityTone {
  const l = label.toLowerCase()
  if (/withdr|reject|refus|remov|unlink|unalign|not aligned|cannot|flag|cancel|clarification|returned|sent back|hold/.test(l)) return 'amber'
  if (/approved|verified|accepted|aligned|passed/.test(l)) return 'green'
  if (/sent|shared|submit|added|created|upload|linked|edited|recorded|assigned|converted|raised/.test(l)) return 'blue'
  return 'neutral'
}

type Timed = { key: string; atIso: string | null; actor: string | null; important?: boolean; isNew?: boolean; tone?: ActivityTone }
/** One line of the trail: its headline record, and every record the same action wrote (newest first). */
export type ActivityLine<T> = { key: string; head: T; records: T[]; isNew: boolean }

/** Records one person's action wrote together are this close; two separate actions are not. */
const SAME_ACTION_MS = 2_000

/** The record that names the line: the approval itself, else the first decision or change. */
const weight = (i: Timed) => (i.important ? 1 : 0) + (i.important && i.tone === 'green' ? 1 : 0)

/** One action is one line: neighbouring records by the same person, written at the same moment. Nothing is dropped. */
export function activityLines<T extends Timed>(items: readonly T[]): ActivityLine<T>[] {
  const lines: ActivityLine<T>[] = []
  for (const item of items) {
    const last = lines[lines.length - 1]
    const first = last?.records[0]
    if (first?.atIso && item.atIso && first.actor === item.actor
      && Math.abs(Date.parse(first.atIso) - Date.parse(item.atIso)) <= SAME_ACTION_MS) {
      last.records.push(item)
      if (weight(item) > weight(last.head)) last.head = item
      last.isNew = last.isNew || !!item.isNew
    } else lines.push({ key: item.key, head: item, records: [item], isNew: !!item.isNew })
  }
  return lines
}

/** The lines under their day (India time): "Today", "Yesterday", "25 Dec 2026". */
export function activityDays<T extends Timed>(lines: readonly ActivityLine<T>[], now = new Date()): { day: string; lines: ActivityLine<T>[] }[] {
  const today = istDay(now.toISOString())
  const days: { day: string; lines: ActivityLine<T>[] }[] = []
  for (const line of lines) {
    const iso = line.records[0].atIso
    const ago = iso ? daysBetween(istDay(iso), today) : null
    const day = !iso ? 'Date not recorded' : ago === 0 ? 'Today' : ago === 1 ? 'Yesterday'
      : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    if (days[days.length - 1]?.day === day) days[days.length - 1].lines.push(line)
    else days.push({ day, lines: [line] })
  }
  return days
}

/** "06:00 pm", India time. */
export const activityTime = (iso: string | null) => (iso
  ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '—')

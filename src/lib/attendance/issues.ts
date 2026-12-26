// What an employee can report about a day and what an admin can decide about it:
// the choices, the form rules and the wording. No arithmetic here, so the
// employee's pages do not load the salary engine; that half is ./issueDecision.ts.
//
// Owner, 2026-12-26: company reasons (vehicle late, punch machine down) are kept
// apart from personal ones.

// ─── What happened, and whose reason it was ──────────────────────────────────

export const ISSUE_KINDS = ['late_arrival', 'early_departure', 'missed_punch', 'marked_absent', 'other'] as const
export type IssueKind = (typeof ISSUE_KINDS)[number]

export const ISSUE_KIND_LABEL: Record<IssueKind, string> = {
  late_arrival:    'Came late',
  early_departure: 'Left early',
  missed_punch:    'Missed a punch',
  marked_absent:   'Present but marked absent',
  other:           'Something else',
}

export type IssueSide = 'company' | 'personal'

export const ISSUE_REASONS = {
  company_vehicle:  { side: 'company',  label: 'Company vehicle was late' },
  punch_machine:    { side: 'company',  label: 'Punch machine not working' },
  power_cut:        { side: 'company',  label: 'No electricity' },
  company_work:     { side: 'company',  label: 'Company work' },
  company_other:    { side: 'company',  label: 'Other company reason' },
  medical:          { side: 'personal', label: 'Medical' },
  traffic:          { side: 'personal', label: 'Traffic / transport' },
  family_emergency: { side: 'personal', label: 'Family emergency' },
  personal:         { side: 'personal', label: 'Personal work' },
  other:            { side: 'personal', label: 'Other personal reason' },
} as const satisfies Record<string, { side: IssueSide; label: string }>
export type IssueReason = keyof typeof ISSUE_REASONS

export function reasonsOf(side: IssueSide): IssueReason[] {
  return (Object.keys(ISSUE_REASONS) as IssueReason[]).filter(r => ISSUE_REASONS[r].side === side)
}

/** Null for an issue raised before reasons were asked for. */
export function issueSide(reason: string | null | undefined): IssueSide | null {
  return isIssueReason(reason) ? ISSUE_REASONS[reason].side : null
}

export const isIssueKind = (v: unknown): v is IssueKind => (ISSUE_KINDS as readonly unknown[]).includes(v)
export const isIssueReason = (v: unknown): v is IssueReason => typeof v === 'string' && Object.hasOwn(ISSUE_REASONS, v)

export const MAX_MINUTES = 720
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

/** "10:15" from "10:15", "10:15:00" or nothing. */
export function toHhMm(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().slice(0, 5) : ''
  return CLOCK.test(s) ? s : null
}

function toMinutes(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_MINUTES ? n : null
}

export type IssueDetails = {
  issue_kind: IssueKind
  reason_code: IssueReason
  asked_minutes: number | null
  claimed_in: string | null
  claimed_out: string | null
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

/** The employee's half of the form, for an attendance day. */
export function validateIssueDetails(body: Record<string, unknown>): Parsed<IssueDetails> {
  if (!isIssueKind(body.issue_kind)) return { ok: false, error: 'Choose what happened.' }
  if (!isIssueReason(body.reason_code)) return { ok: false, error: 'Choose the reason: a company reason or a personal one.' }
  const kind = body.issue_kind
  const timed = kind === 'late_arrival' || kind === 'early_departure'
  const minutes = toMinutes(body.asked_minutes)
  if (timed && minutes === null) return { ok: false, error: 'Enter how many minutes, from 1 to 720.' }
  const claims = kind === 'missed_punch' || kind === 'marked_absent'
  const claimedIn  = claims ? toHhMm(body.claimed_in)  : null
  const claimedOut = claims ? toHhMm(body.claimed_out) : null
  if (kind === 'missed_punch' && !claimedIn && !claimedOut)
    return { ok: false, error: 'Enter the actual time of the punch that is missing.' }
  if (claimedIn && claimedOut && claimedOut <= claimedIn)
    return { ok: false, error: 'The time you left must be later than the time you came.' }
  return {
    ok: true,
    value: {
      issue_kind: kind,
      reason_code: body.reason_code,
      asked_minutes: timed ? minutes : null,
      claimed_in: claimedIn,
      claimed_out: claimedOut,
    },
  }
}

// ─── The decision ────────────────────────────────────────────────────────────
//
//   full      none of it is deducted
//   part      only the approved minutes are not deducted
//   times     the day is worked out from the times given here
//   full_day  the day is paid in full
//   none      accepted, salary stays as it is

export const DECISION_EFFECTS = ['full', 'part', 'times', 'full_day', 'none'] as const
export type DecisionEffect = (typeof DECISION_EFFECTS)[number]

export function effectsFor(kind: IssueKind): DecisionEffect[] {
  switch (kind) {
    case 'late_arrival':
    case 'early_departure': return ['full', 'part', 'none']
    case 'missed_punch':    return ['times', 'full', 'none']
    default:                return ['full_day', 'times', 'none']
  }
}

export type IssueDecision = {
  kind: IssueKind
  reason: IssueReason
  effect: DecisionEffect
  minutes: number | null
  in_time: string | null
  out_time: string | null
}

export function validateIssueDecision(body: Record<string, unknown>): Parsed<IssueDecision> {
  if (!isIssueKind(body.issue_kind)) return { ok: false, error: 'Choose what happened.' }
  if (!isIssueReason(body.reason_code)) return { ok: false, error: 'Choose the reason: a company reason or a personal one.' }
  const effect = body.effect as DecisionEffect
  if (!effectsFor(body.issue_kind).includes(effect)) return { ok: false, error: 'Choose what this does to the salary.' }
  const minutes = effect === 'part' ? toMinutes(body.minutes) : null
  if (effect === 'part' && minutes === null) return { ok: false, error: 'Enter the minutes you approve, from 1 to 720.' }
  const inTime  = effect === 'times' ? toHhMm(body.in_time)  : null
  const outTime = effect === 'times' ? toHhMm(body.out_time) : null
  if (effect === 'times' && !inTime && !outTime) return { ok: false, error: 'Enter the actual time in, time out, or both.' }
  return { ok: true, value: { kind: body.issue_kind, reason: body.reason_code, effect, minutes, in_time: inTime, out_time: outTime } }
}

/** One line of the payslip card "Attendance issues and approvals". */
export type AttendanceDecisionLine = {
  id: string
  date: string
  /** "Came late · Company vehicle was late · asked 30 min" */
  what: string
  status: 'approved' | 'rejected' | 'pending'
  /** "15 minutes approved and not deducted. The rest is deducted." */
  outcome: string
  note: string | null
  /** The day's deduction by the machine's record, and as it is counted. Before paid leave. */
  charge_by_machine: number
  charge_counted: number
}

// ─── In words ────────────────────────────────────────────────────────────────

export type DecidedIssue = {
  status: string
  issue_kind?: string | null
  reason_code?: string | null
  asked_minutes?: number | null
  claimed_in?: string | null
  claimed_out?: string | null
  decision_effect?: string | null
  approved_minutes?: number | null
  approved_in?: string | null
  approved_out?: string | null
}

/** "Came late · Company vehicle was late · asked 30 min". Null for an old issue with no details. */
export function issueAskText(o: DecidedIssue): string | null {
  const parts: string[] = []
  if (isIssueKind(o.issue_kind)) parts.push(ISSUE_KIND_LABEL[o.issue_kind])
  if (isIssueReason(o.reason_code)) parts.push(ISSUE_REASONS[o.reason_code].label)
  if (o.asked_minutes) parts.push(`asked ${o.asked_minutes} min`)
  const at = [o.claimed_in && `in ${toHhMm(o.claimed_in)}`, o.claimed_out && `out ${toHhMm(o.claimed_out)}`].filter(Boolean)
  if (at.length) parts.push(`says ${at.join(', ')}`)
  return parts.length ? parts.join(' · ') : null
}

/** What was allowed, in one sentence. Null while pending or rejected. */
export function approvalText(o: DecidedIssue): string | null {
  if (o.status !== 'approved') return null
  switch (o.decision_effect) {
    case 'full':
      return o.issue_kind === 'missed_punch'
        ? 'Approved. The missed punch is not deducted.'
        : `Approved in full. The ${o.issue_kind === 'early_departure' ? 'early exit' : 'late arrival'} is not deducted.`
    case 'part':     return `${o.approved_minutes} minutes approved and not deducted. The rest is deducted.`
    case 'times': {
      const at = [o.approved_in && `in ${toHhMm(o.approved_in)}`, o.approved_out && `out ${toHhMm(o.approved_out)}`].filter(Boolean)
      return `Approved. The day is counted with ${at.join(' and ')}.`
    }
    case 'full_day': return 'Approved. The day is paid in full.'
    case 'none':     return 'Accepted. The salary for this day does not change.'
    default:         return null
  }
}

// ── THE 40% ADVANCE, MEASURED ON THE ORDER'S AMENDED VALUE (20270116000000) ───
//
// A revised PI is in force at the admin's approval and the Order's value moves
// with it. The verified advance is then measured against the NEW value; while
// it is short, production cannot be aligned (the database refuses it:
// orders_alignment_requires_advance) until more payment is verified or an
// administrator approves production below 40% for that value
// (approve_order_advance_exception). An ALIGNED Order that falls short later —
// its value raised, its verified money reduced — loses the alignment at once
// and carries a HOLD until it is aligned again; an Order with no value on
// record is never ready on payment. This file only puts that position into
// words; order_advance_readiness() is what the screen reads.

import { parseUsdRate, storedMoney } from '@/lib/pi/usdMoney'

export type AdvanceHoldCause = 'value_changed' | 'pi_revision' | 'payment_changed'

export type AdvanceHold = {
  id: string
  cause: AdvanceHoldCause | string
  held_at: string | null
  order_value: number | string | null
  previous_order_value: number | string | null
  verified: number | string
  percent: number | string | null
  shortfall: number | string | null
}

export type AdvanceReadiness = {
  order_value: number | string | null
  /** The Total before GST — what percent, required and shortfall are taken of. Null: unknown. */
  advance_base?: number | string | null
  /** False for NULL, zero or NaN: nothing to measure the advance against. */
  value_known?: boolean
  /** An export Order's PI rate: the figures are then said in dollars. */
  usd_rate?: number | string | null
  verified: number | string
  awaiting: number | string
  required: number | string | null
  shortfall: number | string | null
  percent: number | string | null
  threshold_percent: number | string
  below: boolean
  ready: boolean
  exception: {
    source: 'order' | 'pi'
    approved_by: string | null
    approved_at: string | null
    reason?: string | null
    order_value?: number | string | null
  } | null
  /** Readiness removed from an aligned Order that fell short; open until it is aligned again. */
  hold?: AdvanceHold | null
  /**
   * While a hold is open: who may align the Order again (review R1). The
   * current operations reviewer when one can act; otherwise an administrator's
   * recorded recovery. For drawing only — the doors decide again under lock.
   */
  realign?: {
    reviewer_id: string | null
    reviewer_available: boolean
    by_viewer: boolean
    recover_by_viewer: boolean
  } | null
}

const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : 0)

export const rupees = (v: unknown): string =>
  `₹${num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const percentText = (v: unknown): string =>
  `${num(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`

export const ADVANCE_EXCEPTION_ACTION = 'Approve production below 40%…'

export type AdvanceGateView =
  | { kind: 'none' }
  | {
      kind: 'blocked'
      headline: string
      /** Why readiness was removed, when an aligned Order fell short. */
      hold: string | null
      figures: string
      shortfall: string
      awaiting: string | null
      action: string
    }
  | { kind: 'excepted'; headline: string; figures: string; note: string }

/**
 * What the Order page says about the advance. Nothing while the verified
 * advance meets 40% of the Order's value; a blocking panel while it is short;
 * a quiet note once an administrator has approved production below 40%.
 */
/**
 * Which way a value moved: 'raised', 'lowered', or 'changed' when either figure
 * is unknown or they are equal. A LOWER value can put an Order on hold too — an
 * approval given for the old value no longer covers it (review R2). SQL twin:
 * order_value_change_word().
 */
export function valueChangeWord(before: unknown, after: unknown): 'raised' | 'lowered' | 'changed' {
  const known = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v))
  if (!known(before) || !known(after)) return 'changed'
  const a = Number(before), b = Number(after)
  return b > a ? 'raised' : b < a ? 'lowered' : 'changed'
}

/** Why a hold opened, in words that match what happened to the value. */
export function holdCauseText(cause: unknown, previous: unknown, current: unknown): string {
  const dir = valueChangeWord(previous, current)
  if (cause === 'value_changed') return dir === 'changed' ? "the Order's value changed" : `the Order's value was ${dir}`
  if (cause === 'pi_revision') return `a revised PI ${dir} the Order's value`
  if (cause === 'payment_changed') return 'verified payment against it was reduced'
  return 'the Order changed'
}

/** The hold, in one sentence: when, why, and where it left the advance. */
export function advanceHoldSentence(h: AdvanceHold | null | undefined, formatWhen?: (iso: string | null) => string): string | null {
  if (!h) return null
  const when = formatWhen && h.held_at ? ` on ${formatWhen(h.held_at)}` : ''
  const why = holdCauseText(h.cause, h.previous_order_value, h.order_value)
  const where = h.percent == null
    ? 'no Total before GST is on record to measure the advance against'
    : `the verified advance fell to ${percentText(h.percent)} of the Total before GST`
  return `Production readiness was removed${when} because ${why}: ${where}.`
}

export function advanceGateView(r: AdvanceReadiness | null, input: { versionNumber: number | null; approverName?: string | null; formatWhen?: (iso: string | null) => string; /** The Order is on the ERP (aligned): the shortfall is then a warning only (owner, 14 Dec 2026). */ aligned?: boolean }): AdvanceGateView {
  if (!r || !r.below) return { kind: 'none' }
  const threshold = percentText(r.threshold_percent)
  const usdRate = parseUsdRate(r.usd_rate)
  const money = usdRate ? (v: unknown) => storedMoney(usdRate)(num(v)) : rupees
  const valueKnown = r.value_known !== false
  const figures = valueKnown
    ? `${percentText(r.percent)} verified — ${money(r.verified)} of the Total before GST ${money(r.advance_base ?? null)}.`
    : `No Total before GST is on record, so the advance cannot be measured (${money(r.verified)} verified).`
  if (r.ready && r.exception) {
    const who = input.approverName ?? 'an administrator'
    const when = input.formatWhen && r.exception.approved_at ? ` on ${input.formatWhen(r.exception.approved_at)}` : ''
    return {
      kind: 'excepted',
      headline: `Production approved below ${threshold} advance`,
      figures,
      note: r.exception.source === 'pi'
        ? `The PI's own below-${threshold} approval still covers this value.`
        : `Approved by ${who}${when}${r.exception.reason ? `: ${r.exception.reason}` : ''}. A change to the Order's value, a new PI version, or less verified payment needs a new approval.`,
    }
  }
  const version = input.versionNumber ? `PI V${input.versionNumber}` : 'this PI'
  const held = !!r.hold
  return {
    kind: 'blocked',
    headline: held
      ? `Production on hold — advance below ${threshold}`
      : input.aligned
        ? `Advance below ${threshold}`
        : `Advance below ${threshold} — production cannot be aligned`,
    hold: advanceHoldSentence(r.hold, input.formatWhen),
    figures,
    shortfall: valueKnown
      ? `${money(r.shortfall)} more verified payment is needed.`
      : `An administrator's below-${threshold} approval is needed.`,
    awaiting: num(r.awaiting) > 0 ? `${money(r.awaiting)} is awaiting Finance verification and does not count yet.` : null,
    action: held
      ? `Operations can align production again against ${version} once Finance verifies the payment, or an administrator approves production below ${threshold}.`
      : input.aligned
        ? 'A warning only: the Order stays Aligned and its production status does not change.'
        : `Operations can accept ${version} for production once Finance verifies the payment, or an administrator approves production below ${threshold}.`,
  }
}

/**
 * A held Order that is ready again (review W3): the strip says so, amber, so
 * the reviewer knows why "Align production again" is offered. Null otherwise —
 * and never a reason to disable anything.
 */
export function advanceRealignLabel(
  r: AdvanceReadiness | null,
  /**
   * What THIS reader can do about it (review N2): the current reviewer aligns
   * production again, an administrator with no reviewer able to act recovers
   * the alignment, anybody else is told what it is waiting for.
   */
  action: 'realign' | 'recover' | null = null,
): string | null {
  if (!advanceHoldCovered(r)) return null
  const next = action === 'realign' ? 'align production again'
    : action === 'recover' ? 'recover production alignment'
    : 'awaiting production realignment'
  return `Waiting to be aligned again — the advance is covered again; ${next}`
}

/** A held Order whose advance is covered again, waiting only to be aligned again (review N1). */
export function advanceHoldCovered(r: AdvanceReadiness | null): boolean {
  return !!r && !!r.hold && r.ready
}

/**
 * The attention-strip line, or null. The CONSEQUENCE, not the figures: payment
 * is stated in one place on the Order page, the Payment section, where the
 * panel gives the percentage and the shortfall.
 */
export function advanceAttentionLabel(r: AdvanceReadiness | null): string | null {
  if (!r || !r.below || r.ready) return null
  // A WARNING, NOT A STATUS (owner, 14 Dec 2026): nothing is put on hold.
  return `Advance below ${percentText(r.threshold_percent)} — see Payment`
}

/**
 * THE ATTENTION STRIP'S TWO PARTS — a title and one short reason — for the same
 * states advanceAttentionLabel / advanceRealignLabel word as one line. The
 * threshold is the one the database measured against, never a literal.
 *
 *   short, aligned-or-not, no cover   "Advance below 40%" (a warning; owner, 14 Dec 2026)
 *                                      + "Verified advance is below 40%."
 *   held, advance covered again       "Waiting to be aligned again"
 *                                      + "Advance restored to 40%. <what happens next>"
 *                                      or, when an approval covers it, "Production is approved
 *                                      below 40%. <what happens next>"
 */
export type AdvanceAttentionParts = { title: string; detail: string }

export function advanceAttentionParts(r: AdvanceReadiness | null): AdvanceAttentionParts | null {
  if (!r || !r.below || r.ready) return null
  return {
    title: `Advance below ${percentText(r.threshold_percent)}`,
    detail: `Verified advance is below ${percentText(r.threshold_percent)}.`,
  }
}

export function advanceRealignParts(
  r: AdvanceReadiness | null,
  action: 'realign' | 'recover' | null = null,
): AdvanceAttentionParts | null {
  if (!advanceHoldCovered(r) || !r) return null
  const threshold = percentText(r.threshold_percent)
  const next = action === 'realign' ? 'Align production again.'
    : action === 'recover' ? 'An administrator can recover the alignment.'
    : 'Production alignment pending.'
  // An approval covering the Order is not "restored": the money is still short.
  const lead = r.below && r.exception
    ? `Production is approved below ${threshold}.`
    : `Advance restored to ${threshold}.`
  return { title: 'Waiting to be aligned again', detail: `${lead} ${next}` }
}

/** The database's refusal, in the words a person reads. */
export function describeAdvanceRefusal(message: string | null | undefined): string | null {
  const m = message ?? ''
  const at = m.indexOf('ORDER_ADVANCE_BELOW_THRESHOLD: ')
  if (at >= 0) return m.slice(at + 'ORDER_ADVANCE_BELOW_THRESHOLD: '.length)
  const unknown = m.indexOf('ORDER_ADVANCE_VALUE_UNKNOWN: ')
  if (unknown >= 0) return m.slice(unknown + 'ORDER_ADVANCE_VALUE_UNKNOWN: '.length)
  if (m.includes('ORDER_ADVANCE_EXCEPTION_REASON_REQUIRED')) return 'Say why production may go ahead below the 40% advance (at least 10 characters).'
  if (m.includes('ORDER_ADVANCE_EXCEPTION_NOT_NEEDED')) return 'The 40% advance is already verified; no approval is needed.'
  if (m.includes('ORDER_ADVANCE_EXCEPTION_ALREADY_APPROVED')) return 'Production below 40% is already approved for this Order value and PI version.'
  if (m.includes('ORDER_ADVANCE_EXCEPTION_REASON_TOO_LONG')) return 'The reason may be at most 1000 characters.'
  if (m.includes('Only an administrator can approve production below')) return 'Only an administrator can approve production below the 40% advance.'
  return null
}

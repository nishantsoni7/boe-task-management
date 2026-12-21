/**
 * The senior-structure calculator: the month's orders worked out under the old scheme and under the new one, line
 * by line, then side by side. PURE: it is handed the rule values (parseSeniorRules) and the inputs, and reads
 * nothing else. It is a separate module from the Incentives engine on purpose: that engine prices real employees
 * and is not touched here.
 *
 * Units: whole rupees, rates in basis points. Rounding is half-up to the whole rupee, once per order, never on a sum.
 * A rate that needs more than two decimals of a percent is not a rate this tool takes.
 *
 * Rules as the owner decided them (21 Dec 2026, held in the rule data, not here):
 *  - orders fill the target oldest-first and only the part above it earns;
 *  - each order is held to a cap that depends on the year and on the month's band;
 *  - the new structure pays one flat rate on every order, and a higher rate on EVERY earning order when the month's
 *    total is strictly above the step-up level; the old structure pays a rate that depends on the order type;
 *  - an order CONVERTED BY MANAGEMENT earns the senior nothing and is left out entirely (target, month total, band,
 *    step-up level), in the old and the new column alike;
 *  - the team reward is a rate on each junior ORDER, paid only when that junior's orders for the month add up to a
 *    minimum; only a junior order ABOVE a set size earns it (0 = every order), and one order earns up to a top
 *    amount (0 = no top);
 *  - NO CREDITS in any form: a junior's sales never count towards the senior's target, band or step-up level.
 * Not modelled: the old scheme's quarterly bonus. No pod bonus either (the owner took it out on 21 Dec 2026); the
 * stored rule payload may carry extra keys for a later rule, and this file reads none of them.
 */
import type { SeniorRules } from './rules'

export class SeniorInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SeniorInputError'
  }
}

export const RUPEES_PER_LAKH = 100000

/** What the owner can change on the screen. Starts from the rule set (defaultSettings). */
export type SeniorSettings = {
  newTarget: number
  flatBp: number
  stepBp: number
  stepAbove: number
  teamOn: boolean
  teamRateBp: number
  teamJuniorMin: number
  teamCapPerOrder: number // rupees; 0 means no cap
  teamOrderMin: number // rupees; only a junior order above this earns the team reward; 0 means every order
  oldFixed: number
  newGross: number
  deduction: number
}

export type SeniorInput = {
  yearId: number
  /** In the order their first advance payment came. `converted`: converted by management, so it earns nothing and counts for nothing. */
  orders: { typeId: string; rupees: number; converted?: boolean }[]
  /** Each junior's dispatched orders this month, in rupees. */
  juniors: { name: string; orders: number[] }[]
  settings: SeniorSettings
}

export type LineResult = {
  index: number // 1-based position in the month's list, as the owner counts them
  typeId: string
  value: number
  converted: boolean // converted by management: left out, earns nothing
  absorbed: number // goes into filling the target, earns nothing
  eligible: number // earns
  rateBp: number
  oldRateBp: number
  due: number // before the cap
  cap: number
  paid: number
  capped: boolean
}

export type SchemeResult = {
  lines: LineResult[]
  total: number // orders converted by management are not in it
  convertedTotal: number // what was left out
  bandIndex: number
  cap: number
  target: number
  /** The 1-based order that filled the target; 0 when there is no target; null when it was not reached. */
  metAt: number | null
  shortfall: number
  stepApplies: boolean
  incentive: number
}

/** One junior's month: the orders added up against the minimum, then the reward on each order (capped one by one). */
export type TeamJunior = {
  name: string
  rupees: number // all the junior's orders added up
  ok: boolean // reaches the minimum
  orders: { rupees: number; counts: boolean; raw: number; capped: boolean; paid: number }[]
  amount: number
}

export type SeniorResult = {
  old: SchemeResult
  next: SchemeResult
  team: { on: boolean; juniors: TeamJunior[]; amount: number }
  pay: {
    oldFixed: number; newFixed: number
    oldIncentive: number; newIncentive: number
    oldInHand: number; newInHand: number
    fixedDiff: number; incentiveDiff: number; totalDiff: number
  }
}

/** The rule set's own figures as the first settings. */
export function defaultSettings(rules: SeniorRules): SeniorSettings {
  return {
    newTarget: rules.newScheme.target, flatBp: rules.newScheme.flatBp, stepBp: rules.newScheme.stepBp, stepAbove: rules.newScheme.stepAbove,
    teamOn: rules.start?.teamOn ?? false, teamRateBp: rules.team.rateBp, teamJuniorMin: rules.team.juniorMin, teamCapPerOrder: rules.team.capPerOrder, teamOrderMin: rules.team.orderMin,
    oldFixed: rules.pay.oldFixed, newGross: rules.pay.newGross, deduction: rules.pay.deduction,
  }
}

/** A typed number of lakh as whole rupees. Anything that is not a number of 0 or more is 0, as an empty box is. */
export function lakhToRupees(lakh: number): number {
  return Number.isFinite(lakh) && lakh > 0 ? Math.round(lakh * RUPEES_PER_LAKH) : 0
}

/** A typed percent as basis points (two decimals of a percent). */
export function percentToBp(pct: number): number {
  return Number.isFinite(pct) && pct > 0 ? Math.round(pct * 100) : 0
}

const LIMIT = 1e12 // keeps value x rate far below 2^53

function money(n: number, what: string): number {
  if (!Number.isInteger(n) || n < 0 || n > LIMIT) throw new SeniorInputError(`${what} must be a whole number of rupees, 0 or more`)
  return n
}

/** amount x rate, half-up to the whole rupee. */
export function ofRate(amount: number, bp: number): number {
  return Math.floor((2 * amount * bp + 10000) / 20000)
}

function bandIndexOf(rules: SeniorRules, total: number): number {
  let at = 0
  rules.bands.forEach((b, i) => { if (total >= b.from) at = i })
  return at
}

type Basis = { index: number; typeId: string; value: number; oldRateBp: number; converted: boolean }

function runScheme(caps: number[], bandIndex: number, lines: Basis[], opts: {
  target: number
  rateFor: (l: Basis, stepApplies: boolean) => number
  stepAbove: number | null // null: no step-up in this scheme
}): SchemeResult {
  const total = lines.reduce((s, l) => s + (l.converted ? 0 : l.value), 0)
  const convertedTotal = lines.reduce((s, l) => s + (l.converted ? l.value : 0), 0)
  const cap = caps[bandIndex]
  const stepApplies = opts.stepAbove !== null && total > opts.stepAbove // strictly above
  let pos = 0
  let metAt: number | null = opts.target <= 0 ? 0 : null
  let incentive = 0
  const out = lines.map((l): LineResult => {
    if (l.converted) {
      return { index: l.index, typeId: l.typeId, value: l.value, converted: true, absorbed: 0, eligible: 0, rateBp: 0, oldRateBp: l.oldRateBp, due: 0, cap, paid: 0, capped: false }
    }
    const lo = pos
    const hi = pos + l.value
    pos = hi
    const absorbed = Math.min(l.value, Math.max(0, opts.target - lo))
    if (metAt === null && hi >= opts.target) metAt = l.index
    const eligible = l.value - absorbed
    const rateBp = opts.rateFor(l, stepApplies)
    const due = ofRate(eligible, rateBp)
    const paid = Math.min(due, cap)
    incentive += paid
    return { index: l.index, typeId: l.typeId, value: l.value, converted: false, absorbed, eligible, rateBp, oldRateBp: l.oldRateBp, due, cap, paid, capped: due > cap }
  })
  return { lines: out, total, convertedTotal, bandIndex, cap, target: opts.target, metAt, shortfall: Math.max(0, opts.target - total), stepApplies, incentive }
}

export function calculateSenior(rules: SeniorRules, input: SeniorInput): SeniorResult {
  const year = rules.years.find(y => y.id === input.yearId)
  if (!year) throw new SeniorInputError('That year is not in the rules.')
  const s = input.settings
  const types = new Map(rules.orderTypes.map(t => [t.id, t]))

  const lines: Basis[] = input.orders.map((o, i) => {
    const t = types.get(o.typeId)
    if (!t) throw new SeniorInputError(`Order ${i + 1} has a type the rules do not have.`)
    return { index: i + 1, typeId: o.typeId, value: money(o.rupees, `Order ${i + 1}`), oldRateBp: t.oldRateBp, converted: o.converted === true }
  })
  const total = lines.reduce((sum, l) => sum + (l.converted ? 0 : l.value), 0)
  const band = bandIndexOf(rules, total)

  const old = runScheme(year.caps, band, lines, { target: year.oldTarget, rateFor: l => l.oldRateBp, stepAbove: null })
  const next = runScheme(year.caps, band, lines, {
    target: money(s.newTarget, 'The new target'),
    rateFor: (_l, step) => (step ? s.stepBp : s.flatBp),
    stepAbove: money(s.stepAbove, 'The step-up level'),
  })

  const juniors = input.juniors.map((j, i) => {
    const orders = j.orders.map((v, k) => money(v, `Junior ${i + 1} order ${k + 1}`))
    return { name: j.name, orders, rupees: orders.reduce((sum, v) => sum + v, 0) }
  })

  // The minimum is on the junior's month (all orders added up); the reward is on each order, held to the cap one by one.
  const cap = money(s.teamCapPerOrder, 'The team reward cap')
  const orderMin = money(s.teamOrderMin ?? 0, 'The team reward order size')
  const teamJuniors: TeamJunior[] = s.teamOn
    ? juniors.map(j => {
      const ok = j.rupees >= s.teamJuniorMin
      const orders = j.orders.map(v => {
        const counts = v > orderMin
        const raw = counts ? ofRate(v, s.teamRateBp) : 0
        const capped = cap > 0 && raw > cap
        return { rupees: v, counts, raw, capped, paid: !ok ? 0 : capped ? cap : raw }
      })
      return { name: j.name, rupees: j.rupees, ok, orders, amount: orders.reduce((sum, o) => sum + o.paid, 0) }
    })
    : []
  const teamAmount = teamJuniors.reduce((sum, j) => sum + j.amount, 0)

  const oldFixed = money(s.oldFixed, 'Old fixed pay')
  const newFixed = money(s.newGross, 'New fixed pay') - money(s.deduction, 'The deduction')
  const oldIncentive = old.incentive
  const newIncentive = next.incentive + teamAmount
  const oldInHand = oldFixed + oldIncentive
  const newInHand = newFixed + newIncentive
  return {
    old, next,
    team: { on: s.teamOn, juniors: teamJuniors, amount: teamAmount },
    pay: {
      oldFixed, newFixed, oldIncentive, newIncentive, oldInHand, newInHand,
      fixedDiff: newFixed - oldFixed, incentiveDiff: newIncentive - oldIncentive, totalDiff: newInHand - oldInHand,
    },
  }
}

/**
 * The calculator screen's form, as the owner types it (text boxes: lakh, percent, rupees), and its conversion to
 * the engine's input. Pure, so a test can drive it without a browser. No rule value lives here: the starting form
 * is built from the rule set the database sent.
 */
import { defaultSettings, lakhToRupees, percentToBp, type SeniorInput, type SeniorSettings, RUPEES_PER_LAKH } from './calculate'
import type { SeniorRules } from './rules'

export type SeniorForm = {
  yearId: number
  orders: { typeId: string; lakh: string }[]
  juniors: { name: string; orders: string[] }[] // each order in lakh
  newTarget: string // lakh
  flatPct: string
  stepPct: string
  stepAbove: string // lakh
  teamOn: boolean
  teamRatePct: string
  teamMin: string // lakh
  teamCap: string // rupees; 0 means no cap
  podOn: boolean
  podSeniorMin: string // lakh
  podJuniorMin: string // lakh
  podSeniorBonus: string // rupees
  podJuniorBonus: string // rupees
  oldFixed: string // rupees
  newGross: string // rupees
  deduction: string // rupees
}

/** A typed number: anything that is not a number of 0 or more is 0, as an empty box is. */
export const typed = (s: string): number => {
  const v = parseFloat(s)
  return Number.isFinite(v) && v >= 0 ? v : 0
}

const trim = (n: number): string => String(+n.toFixed(5))
const lakhText = (rupees: number): string => trim(rupees / RUPEES_PER_LAKH)

export function initialForm(rules: SeniorRules): SeniorForm {
  const d: SeniorSettings = defaultSettings(rules)
  const start = rules.start
  return {
    yearId: start?.yearId ?? rules.years[0].id,
    orders: (start?.orders ?? []).map(o => ({ typeId: o.typeId, lakh: trim(o.lakh) })),
    juniors: (start?.juniors ?? []).map(j => ({ name: j.name, orders: j.orders.map(trim) })),
    newTarget: lakhText(d.newTarget), flatPct: trim(d.flatBp / 100), stepPct: trim(d.stepBp / 100), stepAbove: lakhText(d.stepAbove),
    teamOn: d.teamOn, teamRatePct: trim(d.teamRateBp / 100), teamMin: lakhText(d.teamJuniorMin), teamCap: String(d.teamCapPerOrder),
    podOn: d.podOn, podSeniorMin: lakhText(d.podSeniorMin), podJuniorMin: lakhText(d.podJuniorMin),
    podSeniorBonus: String(d.podSeniorBonus), podJuniorBonus: String(d.podJuniorBonus),
    oldFixed: String(d.oldFixed), newGross: String(d.newGross), deduction: String(d.deduction),
  }
}

export function formToInput(f: SeniorForm): SeniorInput {
  const rupees = (s: string) => Math.round(typed(s))
  return {
    yearId: f.yearId,
    orders: f.orders.map(o => ({ typeId: o.typeId, rupees: lakhToRupees(typed(o.lakh)) })),
    juniors: f.juniors.map(j => ({ name: j.name, orders: j.orders.map(v => lakhToRupees(typed(v))) })),
    settings: {
      newTarget: lakhToRupees(typed(f.newTarget)), flatBp: percentToBp(typed(f.flatPct)), stepBp: percentToBp(typed(f.stepPct)),
      stepAbove: lakhToRupees(typed(f.stepAbove)),
      teamOn: f.teamOn, teamRateBp: percentToBp(typed(f.teamRatePct)), teamJuniorMin: lakhToRupees(typed(f.teamMin)), teamCapPerOrder: rupees(f.teamCap),
      podOn: f.podOn, podSeniorMin: lakhToRupees(typed(f.podSeniorMin)), podJuniorMin: lakhToRupees(typed(f.podJuniorMin)),
      podSeniorBonus: rupees(f.podSeniorBonus), podJuniorBonus: rupees(f.podJuniorBonus),
      oldFixed: rupees(f.oldFixed), newGross: rupees(f.newGross), deduction: rupees(f.deduction),
    },
  }
}

/** Replace the month's orders with one of the rule set's samples. */
export function withSample(rules: SeniorRules, f: SeniorForm, index: number): SeniorForm {
  const s = rules.samples[index]
  return s ? { ...f, orders: s.orders.map(o => ({ typeId: o.typeId, lakh: trim(o.lakh) })) } : f
}

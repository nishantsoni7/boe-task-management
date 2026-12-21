/**
 * A person's STRUCTURE PAGE: the incentive structure that applies to one senior, explained with worked months. It holds
 * nothing but the structure (target, rates, the higher rate above the big-month line, caps by band, the team reward)
 * and worked incentive amounts: never fixed pay, in-hand pay, an offer, a role or a story.
 *
 * THE VALUES ARE NOT IN THIS REPOSITORY. A page is one row of incentive_owner_docs (kind 'structure') loaded from a
 * private SQL file; the bands, caps and order types come from the shared rule set (rules.ts), and this row adds only
 * what is particular to the person (the year, the few settings that differ, and the sample months). The page is drawn
 * by the same engine as the calculator (calculateSenior), so the two can never disagree.
 *
 * Each page is its own row, so another person's page (or a different structure, for the juniors, later) is one more
 * row and the hub lists it by itself; no code change is needed to add a page of this kind.
 */
import { calculateSenior, defaultSettings, lakhToRupees, type SeniorInput, type SeniorResult, type SeniorSettings } from './calculate'
import { SeniorRulesError, type SeniorRules } from './rules'

export type StructureOverrides = Partial<Pick<SeniorSettings, 'newTarget' | 'flatBp' | 'stepBp' | 'stepAbove' | 'teamRateBp' | 'teamJuniorMin' | 'teamCapPerOrder'>>

export type StructureMonth = {
  label: string
  orders: { typeId: string; lakh: number; converted: boolean }[]
  juniors: { name: string; orders: number[] }[] // each order in lakh
}

export type StructureDoc = {
  yearId: number
  /** Only what differs from the shared rule set, in rupees and basis points. */
  overrides: StructureOverrides
  /** Show today's scheme beside the new structure (the incentive amounts only). */
  compareToday: boolean
  months: StructureMonth[]
}

const fail = (m: string): never => { throw new SeniorRulesError(m) }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown, where: string): Record<string, unknown> => (isObj(v) ? v : fail(`${where} is missing`))
const list = (v: unknown, where: string, min: number, max: number): unknown[] =>
  (Array.isArray(v) && v.length >= min && v.length <= max ? v : fail(`${where} must be a list of ${min} to ${max}`))
const whole = (v: unknown, where: string, max = 1e12): number =>
  (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fail(`${where} must be a whole number, 0 or more`))
const lakhNumber = (v: unknown, where: string): number =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e7 ? v : fail(`${where} must be a number of lakh`))
const text = (v: unknown, where: string): string => (typeof v === 'string' && v.trim() ? v.trim() : fail(`${where} must be a word or two`))

/** Parse a stored structure page against the rule set it will be drawn with. Throws SeniorRulesError. Unknown keys are left alone. */
export function parseStructureDoc(payload: unknown, rules: SeniorRules): StructureDoc {
  const p = obj(payload, 'The page')
  const yearId = whole(p.yearId, 'the year', 100)
  if (!rules.years.some(y => y.id === yearId)) fail('the page names a year the rules do not have')

  const o = p.overrides == null ? {} : obj(p.overrides, 'overrides')
  const overrides: StructureOverrides = {}
  if (o.newTarget != null) overrides.newTarget = whole(o.newTarget, 'the target')
  if (o.flatBp != null) overrides.flatBp = whole(o.flatBp, 'the flat rate', 10000)
  if (o.stepBp != null) overrides.stepBp = whole(o.stepBp, 'the higher rate', 10000)
  if (o.stepAbove != null) overrides.stepAbove = whole(o.stepAbove, 'the higher-rate level')
  if (o.teamRateBp != null) overrides.teamRateBp = whole(o.teamRateBp, 'the team reward rate', 10000)
  if (o.teamJuniorMin != null) overrides.teamJuniorMin = whole(o.teamJuniorMin, 'the team reward minimum')
  if (o.teamCapPerOrder != null) overrides.teamCapPerOrder = whole(o.teamCapPerOrder, 'the team reward cap')

  const typeIds = new Set(rules.orderTypes.map(t => t.id))
  const months = list(p.months, 'months', 1, 24).map((m, i): StructureMonth => {
    const r = obj(m, `month ${i + 1}`)
    return {
      label: text(r.label, `month ${i + 1} label`),
      orders: list(r.orders, `month ${i + 1} orders`, 0, 40).map((x, k) => {
        const q = obj(x, `month ${i + 1} order ${k + 1}`)
        const typeId = text(q.typeId, `month ${i + 1} order ${k + 1} type`)
        if (!typeIds.has(typeId)) fail(`month ${i + 1} order ${k + 1} names an order type the rules do not have`)
        return { typeId, lakh: lakhNumber(q.lakh, `month ${i + 1} order ${k + 1} value`), converted: q.converted === true }
      }),
      juniors: list(r.juniors ?? [], `month ${i + 1} juniors`, 0, 10).map((j, k) => {
        const q = obj(j, `month ${i + 1} junior ${k + 1}`)
        return { name: text(q.name, `month ${i + 1} junior ${k + 1} name`), orders: list(q.orders, `month ${i + 1} junior ${k + 1} orders`, 0, 40).map(v => lakhNumber(v, `month ${i + 1} junior ${k + 1} order`)) }
      }),
    }
  })
  return { yearId, overrides, compareToday: p.compareToday === true, months }
}

/** The settings this page is drawn with: the shared rule set's, with the page's own figures over them. The team reward is part of every page. */
export function structureSettings(rules: SeniorRules, doc: StructureDoc): SeniorSettings {
  return { ...defaultSettings(rules), ...doc.overrides, teamOn: true }
}

export function structureInput(rules: SeniorRules, doc: StructureDoc, month: StructureMonth): SeniorInput {
  return {
    yearId: doc.yearId,
    orders: month.orders.map(o => ({ typeId: o.typeId, rupees: lakhToRupees(o.lakh), converted: o.converted })),
    juniors: month.juniors.map(j => ({ name: j.name, orders: j.orders.map(lakhToRupees) })),
    settings: structureSettings(rules, doc),
  }
}

/** One worked month. The pay part of the result is never drawn on a structure page. */
export function structureMonth(rules: SeniorRules, doc: StructureDoc, month: StructureMonth): SeniorResult {
  return calculateSenior(rules, structureInput(rules, doc, month))
}

/** The smallest junior order (rupees) on which the team reward cap starts to bind: the order value at which the reward equals the cap. 0 when there is no cap or no rate. */
export function teamCapBindsAbove(settings: SeniorSettings): number {
  return settings.teamCapPerOrder > 0 && settings.teamRateBp > 0 ? Math.round((settings.teamCapPerOrder * 10000) / settings.teamRateBp) : 0
}

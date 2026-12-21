/**
 * The rule values of the senior-structure calculator (the owner's private tool, never shown to anybody else).
 *
 * THE VALUES ARE NOT IN THIS REPOSITORY. The repository is public and the scheme is pay information, so the real
 * rule set lives in the database (table incentive_owner_docs, kind 'rules') and is loaded by a private SQL file
 * that is never committed, the same way the Incentives rule table is. This file holds only the SHAPE of that set
 * and a strict parser: a set that does not fit is refused in words, never patched with a default figure.
 *
 * Units: whole rupees, rates in basis points (100 = 1%). Whole rupees, not paise, on purpose: the calculator never
 * mixes with the ledger and the owner thinks in rupees and lakh.
 * shortcut: whole rupees, because nothing here is stored or paid; use paise if this ever reads real orders.
 */

export const SENIOR_RULES_DOC_KEY = 'senior-calculator'

export type SeniorBand = { label: string; from: number }
export type SeniorYear = { id: number; label: string; oldTarget: number; caps: number[] }
export type SeniorOrderType = { id: string; label: string; oldRateBp: number }
export type SeniorSampleOrder = { typeId: string; lakh: number }

export type SeniorRules = {
  bands: SeniorBand[]
  years: SeniorYear[]
  orderTypes: SeniorOrderType[]
  newScheme: { target: number; flatBp: number; stepBp: number; stepAbove: number }
  /** capPerOrder: the most one junior order can pay, in rupees; 0 means no cap. */
  team: { rateBp: number; juniorMin: number; capPerOrder: number }
  /** The pod bonus, when the structure has one; null when it does not (the screen then shows no pod section). */
  pod: { seniorMin: number; juniorMin: number; seniorBonus: number; juniorBonus: number; maxJuniors: number } | null
  pay: { oldFixed: number; newGross: number; deduction: number }
  /** What the screen opens with (optional). */
  start: { yearId: number; orders: SeniorSampleOrder[]; juniors: { name: string; orders: number[] }[]; teamOn: boolean; podOn: boolean } | null
  /** Months the owner can load with one click (optional). */
  samples: { label: string; orders: SeniorSampleOrder[] }[]
}

export class SeniorRulesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SeniorRulesError'
  }
}

const fail = (m: string): never => { throw new SeniorRulesError(m) }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, where: string): string => (typeof v === 'string' && v.trim() ? v.trim() : fail(`${where} must be a word or two`))
const whole = (v: unknown, where: string, max = 1e12): number =>
  (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fail(`${where} must be a whole number, 0 or more`))
const rate = (v: unknown, where: string): number => whole(v, where, 10000)
const list = (v: unknown, where: string, min: number, max: number): unknown[] =>
  (Array.isArray(v) && v.length >= min && v.length <= max ? v : fail(`${where} must be a list of ${min} to ${max}`))
const obj = (v: unknown, where: string): Record<string, unknown> => (isObj(v) ? v : fail(`${where} is missing`))

function sampleOrders(v: unknown, where: string, typeIds: Set<string>): SeniorSampleOrder[] {
  return list(v, where, 0, 40).map((o, i) => {
    const r = obj(o, `${where} ${i + 1}`)
    const typeId = text(r.typeId, `${where} ${i + 1} type`)
    if (!typeIds.has(typeId)) fail(`${where} ${i + 1} names an order type the rules do not have`)
    const lakh = r.lakh
    if (typeof lakh !== 'number' || !Number.isFinite(lakh) || lakh < 0 || lakh > 1e7) fail(`${where} ${i + 1} value must be a number of lakh`)
    return { typeId, lakh: lakh as number }
  })
}

/** Parse the stored rule payload. Throws SeniorRulesError, with a sentence the owner can act on. */
export function parseSeniorRules(payload: unknown): SeniorRules {
  const p = obj(payload, 'The rule set')

  const bands = list(p.bands, 'bands', 1, 12).map((b, i) => {
    const r = obj(b, `band ${i + 1}`)
    return { label: text(r.label, `band ${i + 1} label`), from: whole(r.from, `band ${i + 1} start`) }
  })
  if (bands[0].from !== 0) fail('the first band must start at 0')
  bands.forEach((b, i) => { if (i > 0 && b.from <= bands[i - 1].from) fail('band starts must go up') })

  const seenYear = new Set<number>()
  const years = list(p.years, 'years', 1, 12).map((y, i) => {
    const r = obj(y, `year ${i + 1}`)
    const id = whole(r.id, `year ${i + 1} id`, 100)
    if (seenYear.has(id)) fail(`year ${id} appears twice`)
    seenYear.add(id)
    const caps = list(r.caps, `year ${id} caps`, bands.length, bands.length).map((c, j) => whole(c, `year ${id} cap ${j + 1}`))
    return { id, label: text(r.label, `year ${id} label`), oldTarget: whole(r.oldTarget, `year ${id} old target`), caps }
  })

  const seenType = new Set<string>()
  const orderTypes = list(p.orderTypes, 'order types', 1, 20).map((t, i) => {
    const r = obj(t, `order type ${i + 1}`)
    const id = text(r.id, `order type ${i + 1} id`)
    if (!/^[a-z0-9_]{1,40}$/.test(id)) fail(`order type id "${id}" must be lowercase letters, digits or underscores`)
    if (seenType.has(id)) fail(`order type ${id} appears twice`)
    seenType.add(id)
    return { id, label: text(r.label, `order type ${id} label`), oldRateBp: rate(r.oldRateBp, `order type ${id} old rate`) }
  })

  const n = obj(p.newScheme, 'newScheme')
  const newScheme = {
    target: whole(n.target, 'new target'), flatBp: rate(n.flatBp, 'flat rate'),
    stepBp: rate(n.stepBp, 'step-up rate'), stepAbove: whole(n.stepAbove, 'step-up level'),
  }
  const t = obj(p.team, 'team')
  const team = {
    rateBp: rate(t.rateBp, 'team reward rate'), juniorMin: whole(t.juniorMin, 'team reward minimum'),
    capPerOrder: t.capPerOrder == null ? 0 : whole(t.capPerOrder, 'team reward cap'),
  }
  let pod: SeniorRules['pod'] = null
  if (p.pod != null) {
    const d = obj(p.pod, 'pod')
    pod = {
      seniorMin: whole(d.seniorMin, 'pod senior minimum'), juniorMin: whole(d.juniorMin, 'pod junior minimum'),
      seniorBonus: whole(d.seniorBonus, 'pod senior bonus'), juniorBonus: whole(d.juniorBonus, 'pod junior bonus'),
      maxJuniors: whole(d.maxJuniors, 'pod junior limit', 5),
    }
    if (pod.maxJuniors < 1) fail('a pod must allow at least one junior')
  }
  const f = obj(p.pay, 'pay')
  const pay = { oldFixed: whole(f.oldFixed, 'old fixed pay'), newGross: whole(f.newGross, 'new fixed pay'), deduction: whole(f.deduction, 'deduction') }

  let start: SeniorRules['start'] = null
  if (p.start != null) {
    const s = obj(p.start, 'start')
    const yearId = whole(s.yearId, 'start year', 100)
    if (!seenYear.has(yearId)) fail('the starting year is not one of the years')
    start = {
      yearId,
      orders: sampleOrders(s.orders, 'starting order', seenType),
      juniors: list(s.juniors, 'starting juniors', 0, 5).map((j, i) => {
        const r = obj(j, `starting junior ${i + 1}`)
        const orders = list(r.orders, `starting junior ${i + 1} orders`, 0, 40).map(v => {
          if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e7) fail(`starting junior ${i + 1} orders must be numbers of lakh`)
          return v as number
        })
        return { name: text(r.name, `starting junior ${i + 1} name`), orders }
      }),
      teamOn: s.teamOn === true,
      podOn: s.podOn === true,
    }
  }
  const samples = p.samples == null ? [] : list(p.samples, 'samples', 0, 30).map((m, i) => {
    const r = obj(m, `sample ${i + 1}`)
    return { label: text(r.label, `sample ${i + 1} label`), orders: sampleOrders(r.orders, `sample ${i + 1} order`, seenType) }
  })

  return { bands, years, orderTypes, newScheme, team, pod, pay, start, samples }
}

/**
 * The FIGURES of a structure page: every standard number the owner may change on the page himself (the monthly
 * target, the fixed salary, the rates, the caps and band limits, the team reward, and today's scheme for the
 * comparison). One flat set, whole rupees and basis points, so it can be saved as it is.
 *
 * NO figure is in this file. The first set is built from the shared rule set and the page's own payload (what the
 * private loader stored); the owner's SAVED set, if there is one, replaces it; what he types in the panel replaces
 * that until he saves or resets. Everything on the page is drawn from the set in use, through the same engine as the
 * calculator, so a changed figure changes every number and every sentence that quotes it.
 *
 * shortcut: the figures belong to ONE page (one person's year and band limits). The shared rule set and the calculator
 * are never edited from a page; use a rule-set edit door if the owner ever wants the shared values changed.
 */
import { lakhToRupees, percentToBp, type SeniorSettings, RUPEES_PER_LAKH } from './calculate'
import { SeniorRulesError, type SeniorRules } from './rules'
import type { StructureDoc } from './structure'

export type Figures = {
  newTarget: number // rupees; the target and the minimum are one number
  newFixed: number // rupees; 0 = none (with oldFixed 0 the page is incentive only)
  oldFixed: number
  deduction: number
  flatBp: number
  stepBp: number
  stepAbove: number // rupees
  caps: number[] // rupees, one per band, for the page's year
  bandFrom: number[] // rupees, one per band; the first is always 0
  teamRateBp: number
  teamCapPerOrder: number // rupees; 0 = no limit
  teamJuniorMin: number // rupees
  oldTarget: number // rupees, today's scheme
  oldRatesBp: Record<string, number> // by order type id, today's scheme
}

const fail = (m: string): never => { throw new SeniorRulesError(m) }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Fixed pay is on the page only when BOTH figures are filled in. */
export const showsPay = (f: Pick<Figures, 'oldFixed' | 'newFixed'>): boolean => f.oldFixed > 0 && f.newFixed > 0

/** The figures a page opens with before the owner has saved anything: the shared rule set, with the page's own payload over it. */
export function baseFigures(rules: SeniorRules, doc: StructureDoc): Figures {
  const year = rules.years.find(y => y.id === doc.yearId) ?? rules.years[0]
  const o = doc.overrides
  return {
    newTarget: o.newTarget ?? rules.newScheme.target,
    newFixed: doc.pay?.newFixed ?? 0,
    oldFixed: doc.pay?.oldFixed ?? 0,
    deduction: doc.pay?.deduction ?? 0,
    flatBp: o.flatBp ?? rules.newScheme.flatBp,
    stepBp: o.stepBp ?? rules.newScheme.stepBp,
    stepAbove: o.stepAbove ?? rules.newScheme.stepAbove,
    caps: [...year.caps],
    bandFrom: rules.bands.map(b => b.from),
    teamRateBp: o.teamRateBp ?? rules.team.rateBp,
    teamCapPerOrder: o.teamCapPerOrder ?? rules.team.capPerOrder,
    teamJuniorMin: o.teamJuniorMin ?? rules.team.juniorMin,
    oldTarget: year.oldTarget,
    oldRatesBp: Object.fromEntries(rules.orderTypes.map(t => [t.id, t.oldRateBp])),
  }
}

const whole = (v: unknown, where: string, max = 1e12): number =>
  (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : fail(`${where} must be a whole number, 0 or more`))

/**
 * Check a set against the rule set it will be drawn with. Returns the first problem as a sentence the owner can act
 * on, or null. Used by the panel (so a bad entry is never applied) and by the save route (so a bad set is never sent).
 */
export function figuresProblem(f: Figures, rules: SeniorRules): string | null {
  if (f.caps.length !== rules.bands.length) return 'There must be one cap for each band.'
  if (f.bandFrom.length !== rules.bands.length) return 'There must be one start for each band.'
  if (f.bandFrom[0] !== 0) return 'The first band must start at 0.'
  for (let i = 1; i < f.bandFrom.length; i++) {
    if (f.bandFrom[i] <= f.bandFrom[i - 1]) return `Band ${rules.bands[i].label} must start higher than band ${rules.bands[i - 1].label}.`
  }
  if (f.flatBp > 10000 || f.stepBp > 10000 || f.teamRateBp > 10000) return 'A rate cannot be above 100%.'
  if (Object.values(f.oldRatesBp).some(r => r > 10000)) return 'A rate cannot be above 100%.'
  if (f.newFixed > 0 && f.deduction > f.newFixed) return 'The deduction cannot be more than the fixed salary.'
  return null
}

/**
 * Read a set that came from the database. Strict about what is there, forgiving about what is not: a figure that is
 * missing takes the base value (so a set saved before a new rule type existed still opens), a figure that is wrong
 * throws SeniorRulesError. Unknown keys are left out.
 */
export function parseFigures(raw: unknown, base: Figures, rules: SeniorRules): Figures {
  if (!isObj(raw)) return fail('The saved figures are not in the right shape')
  const n = (k: keyof Figures, max?: number): number => (raw[k] == null ? (base[k] as number) : whole(raw[k], `the saved ${k}`, max))
  const arr = (k: 'caps' | 'bandFrom'): number[] => {
    if (raw[k] == null) return [...base[k]]
    if (!Array.isArray(raw[k])) return fail(`the saved ${k} must be a list`)
    return (raw[k] as unknown[]).map((v, i) => whole(v, `the saved ${k} ${i + 1}`))
  }
  const rates: Record<string, number> = { ...base.oldRatesBp }
  if (raw.oldRatesBp != null) {
    if (!isObj(raw.oldRatesBp)) fail('the saved rates must be a list')
    for (const [id, v] of Object.entries(raw.oldRatesBp as Record<string, unknown>)) {
      if (id in rates) rates[id] = whole(v, `the saved rate for ${id}`, 10000)
    }
  }
  const f: Figures = {
    newTarget: n('newTarget'), newFixed: n('newFixed'), oldFixed: n('oldFixed'), deduction: n('deduction'),
    flatBp: n('flatBp', 10000), stepBp: n('stepBp', 10000), stepAbove: n('stepAbove'),
    caps: arr('caps'), bandFrom: arr('bandFrom'),
    teamRateBp: n('teamRateBp', 10000), teamCapPerOrder: n('teamCapPerOrder'), teamJuniorMin: n('teamJuniorMin'),
    oldTarget: n('oldTarget'), oldRatesBp: rates,
  }
  const problem = figuresProblem(f, rules)
  if (problem) fail(problem)
  return f
}

/** Two sets are the same figures. */
export const sameFigures = (a: Figures, b: Figures): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
const canon = (f: Figures) => ({ ...f, oldRatesBp: Object.fromEntries(Object.entries(f.oldRatesBp).sort(([x], [y]) => (x < y ? -1 : 1))) })

/**
 * The rule set and the settings the page is drawn with: the figures laid over the shared rules (this page's year caps
 * and old target, every band start, every old rate) and the engine's settings. The team reward is part of every page.
 * With no fixed pay the pay figures are zero, so the engine's pay part is simply not used.
 */
export function applyFigures(rules: SeniorRules, doc: StructureDoc, f: Figures): { rules: SeniorRules; settings: SeniorSettings } {
  const pay = showsPay(f)
  return {
    rules: {
      ...rules,
      bands: rules.bands.map((b, i) => ({ ...b, from: f.bandFrom[i] ?? b.from })),
      years: rules.years.map(y => (y.id === doc.yearId ? { ...y, caps: f.caps, oldTarget: f.oldTarget } : y)),
      orderTypes: rules.orderTypes.map(t => ({ ...t, oldRateBp: f.oldRatesBp[t.id] ?? t.oldRateBp })),
    },
    settings: {
      newTarget: f.newTarget, flatBp: f.flatBp, stepBp: f.stepBp, stepAbove: f.stepAbove,
      teamOn: true, teamRateBp: f.teamRateBp, teamJuniorMin: f.teamJuniorMin, teamCapPerOrder: f.teamCapPerOrder,
      // shortcut: the order size is not a panel figure (the save door does not take it yet); it comes from the page or the rules
      teamOrderMin: doc.overrides.teamOrderMin ?? rules.team.orderMin,
      oldFixed: pay ? f.oldFixed : 0, newGross: pay ? f.newFixed : 0, deduction: pay ? f.deduction : 0,
    },
  }
}

// ── The panel's fields ─────────────────────────────────────────────────────────────────────────────────

export type FieldUnit = 'lakh' | 'rupees' | 'percent'
export type Field = {
  id: string
  group: 'Target and pay' | 'Incentive' | 'Caps and bands' | 'Team reward' | "Today's scheme"
  label: string
  unit: FieldUnit
  hint?: string
  get: (f: Figures) => number // in the unit shown (lakh, rupees or percent)
  set: (f: Figures, v: number) => Figures
}

const trim = (n: number): number => +n.toFixed(5)
const toLakh = (r: number): number => trim(r / RUPEES_PER_LAKH)
const toPct = (bp: number): number => trim(bp / 100)

/** The panel's fields, built from the rule set (one cap and one start per band, one rate per order type). */
export function fieldList(rules: SeniorRules): Field[] {
  const out: Field[] = [
    { id: 'newTarget', group: 'Target and pay', label: 'Monthly target (also the minimum)', unit: 'lakh', get: f => toLakh(f.newTarget), set: (f, v) => ({ ...f, newTarget: lakhToRupees(v) }) },
    { id: 'newFixed', group: 'Target and pay', label: 'New fixed salary', unit: 'rupees', hint: 'Leave both salaries empty to show incentive only.', get: f => f.newFixed, set: (f, v) => ({ ...f, newFixed: Math.round(v) }) },
    { id: 'deduction', group: 'Target and pay', label: 'Standard deduction', unit: 'rupees', get: f => f.deduction, set: (f, v) => ({ ...f, deduction: Math.round(v) }) },
    { id: 'flatBp', group: 'Incentive', label: 'Standard rate', unit: 'percent', get: f => toPct(f.flatBp), set: (f, v) => ({ ...f, flatBp: percentToBp(v) }) },
    { id: 'stepBp', group: 'Incentive', label: 'Higher rate for a big month', unit: 'percent', get: f => toPct(f.stepBp), set: (f, v) => ({ ...f, stepBp: percentToBp(v) }) },
    { id: 'stepAbove', group: 'Incentive', label: 'Big month starts above', unit: 'lakh', get: f => toLakh(f.stepAbove), set: (f, v) => ({ ...f, stepAbove: lakhToRupees(v) }) },
  ]
  // band by band, each start next to its cap; the first band always starts at 0, so it has no start box, only a note
  rules.bands.forEach((b, i) => {
    if (i > 0) out.push({ id: `band-${i}`, group: 'Caps and bands', label: `Band ${b.label} starts at`, unit: 'lakh', get: f => toLakh(f.bandFrom[i] ?? 0), set: (f, v) => ({ ...f, bandFrom: f.bandFrom.map((x, k) => (k === i ? lakhToRupees(v) : x)) }) })
    out.push({
      id: `cap-${i}`, group: 'Caps and bands', label: `Band ${b.label}: top amount on one order`, unit: 'rupees',
      hint: i === 0 && rules.bands.length > 1
        ? `The month's total net sales decide its band. Band ${b.label} starts at 0 and runs up to where band ${rules.bands[1].label} starts.`
        : undefined,
      get: f => f.caps[i] ?? 0, set: (f, v) => ({ ...f, caps: f.caps.map((x, k) => (k === i ? Math.round(v) : x)) }),
    })
  })
  out.push(
    { id: 'teamRateBp', group: 'Team reward', label: 'Team reward rate', unit: 'percent', get: f => toPct(f.teamRateBp), set: (f, v) => ({ ...f, teamRateBp: percentToBp(v) }) },
    { id: 'teamCapPerOrder', group: 'Team reward', label: 'Limit on one junior order', unit: 'rupees', hint: '0 means no limit.', get: f => f.teamCapPerOrder, set: (f, v) => ({ ...f, teamCapPerOrder: Math.round(v) }) },
    { id: 'teamJuniorMin', group: 'Team reward', label: 'A junior must reach', unit: 'lakh', get: f => toLakh(f.teamJuniorMin), set: (f, v) => ({ ...f, teamJuniorMin: lakhToRupees(v) }) },
    { id: 'oldTarget', group: "Today's scheme", label: "Today's monthly target", unit: 'lakh', get: f => toLakh(f.oldTarget), set: (f, v) => ({ ...f, oldTarget: lakhToRupees(v) }) },
    { id: 'oldFixed', group: "Today's scheme", label: "Today's fixed salary", unit: 'rupees', get: f => f.oldFixed, set: (f, v) => ({ ...f, oldFixed: Math.round(v) }) },
  )
  rules.orderTypes.forEach(t => {
    out.push({ id: `old-${t.id}`, group: "Today's scheme", label: `Today's rate: ${t.label}`, unit: 'percent', get: f => toPct(f.oldRatesBp[t.id] ?? 0), set: (f, v) => ({ ...f, oldRatesBp: { ...f.oldRatesBp, [t.id]: percentToBp(v) } }) })
  })
  return out
}

/** What a box shows for a number in its unit. */
export const fieldText = (v: number): string => String(v)

/** A typed box as a number, or null when it is empty, not a number or negative. */
export function typedNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, '')
  if (t === '') return null
  const v = Number(t)
  return Number.isFinite(v) && v >= 0 ? v : null
}

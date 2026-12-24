/**
 * A person's STRUCTURE PAGE: the page the owner shows one senior. The incentive structure, worked months, what we
 * expect and where this can lead, as a finished page. This file is the SHAPE of the stored page and its strict parser;
 * the drawing is in page.ts (the model) and the screen.
 *
 * THE VALUES ARE NOT IN THIS REPOSITORY. A page is one row of incentive_owner_docs (kind 'structure') loaded from a
 * private SQL file. The bands, caps and order types come from the shared rule set (rules.ts); this row adds what is
 * particular to the person: the year, the few settings that differ, the fixed pay (when there is one), the sample
 * months, and the words (title, lead, expectations, growth). Every block after the months is OPTIONAL: a block that is
 * not there draws nothing. A page stored before these blocks existed still reads and draws.
 *
 * A sentence that quotes a scheme figure is stored with placeholders ("Minimum {target} of net sales", see tokens.ts)
 * and filled from the figures in use, so it follows the owner's adjustments. Months and totals are worked by the same
 * engine as the calculator (calculateSenior), so the page can never disagree with it.
 *
 * Each page is its own row: another person's page (or a different structure, for the juniors, later) is one more row
 * and the hub lists it by itself; no code change is needed.
 */
import { calculateSenior, defaultSettings, lakhToRupees, ofRate, type SeniorInput, type SeniorResult, type SeniorSettings } from './calculate'
import { SeniorRulesError, type SeniorRules } from './rules'
import { checkedText } from './tokens'

export type StructureOverrides = Partial<Pick<SeniorSettings, 'newTarget' | 'flatBp' | 'stepBp' | 'stepAbove' | 'teamRateBp' | 'teamJuniorMin' | 'teamCapPerOrder'>>

export type StructureMonth = {
  label: string
  orders: { typeId: string; lakh: number; converted: boolean }[]
  juniors: { name: string; orders: number[] }[] // each order in lakh
  /** The whole sales team's net sales this month (lakh): only on a page whose today is a team scheme. */
  teamTotalLakh: number | null
}

/**
 * Today's scheme when it paid on the WHOLE SALES TEAM's monthly total instead of the person's own orders (rupees, basis
 * points): nothing up to the line; above it, the rate of the highest step the total passed, on the part above the line;
 * and, below `shortBelow`, a share of the shortfall taken off (it can take the month below the fixed pay).
 */
export type TodayTeam = { line: number; slabs: { from: number; bp: number }[]; shortBelow: number; shortBp: number }

export type ChangeKey = 'fixed' | 'rate' | 'target' | 'big' | 'caps' | 'team'
export const CHANGE_KEYS: readonly ChangeKey[] = ['fixed', 'rate', 'target', 'big', 'caps', 'team']
export type Tone = 'up' | 'same' | 'note'

/** The sections that can carry one short line in the owner's voice, shown under the section's heading. */
export type HeartKey = 'changes' | 'works' | 'earn' | 'bonus' | 'owner' | 'expect' | 'pods' | 'growth' | 'note'
export const HEART_KEYS: readonly HeartKey[] = ['changes', 'works', 'earn', 'bonus', 'owner', 'expect', 'pods', 'growth', 'note']

export type StructureDoc = {
  yearId: number
  /** Only what differs from the shared rule set, in rupees and basis points. */
  overrides: StructureOverrides
  /** Show today's scheme beside the new structure. */
  compareToday: boolean
  /** Today's scheme, when it was a team-total scheme rather than the shared rule set's old scheme. */
  todayTeam: TodayTeam | null
  months: StructureMonth[]
  // ── optional blocks: absent means nothing is drawn ──
  header: { eyebrow: string; title: string; lead: string } | null
  /** The person's own goal, as the first card at the top. */
  goal: { label: string; value: string; sub: string } | null
  /** One short encouraging line per section, in the owner's voice. */
  hearts: Partial<Record<HeartKey, string>>
  role: { title: string; line: string } | null
  /** Fixed pay in rupees. Absent: the page is incentive only (no fixed-pay card, no fixed rows, no in-hand lines). */
  pay: { oldFixed: number; newFixed: number; deduction: number } | null
  /** The few words under "What it means", by row of the change table. */
  meaning: Partial<Record<ChangeKey, { tone: Tone; text: string }>>
  goodToKnow: string[]
  /** Order sizes (lakh) for the "what one order earns" table. */
  sizesLakh: number[]
  /** Weights over the months (a typical year): same length as the months. */
  typicalYear: { weights: number[]; caption: string } | null
  levers: { tag: string; title: string; text: string; figure: string; note: string }[]
  expect: { lede: string; rows: { k: string; text: string }[] } | null
  // how the pods work together: who steps in, in order, when the person a client needs cannot answer; then the rules
  pods: { lede: string; ladder: { who: string; when: string }[]; rows: { k: string; text: string }[] } | null
  growth: { lede: string; steps: { when: string; amount: string; text: string; now: boolean }[]; commitments: string[]; commitment: string } | null
  /** A section in the owner's own words: the role as one of the owners, and the closing note. */
  owner: Letter | null
  closing: Letter | null
  /** The owner's words at the end, right above where a final offer is accepted. */
  invite: Letter | null
  /** What the person reads once they have accepted. */
  welcome: string | null
  /** A section of its own for an award on top of the month (its figures, then its rules). */
  bonus: Bonus | null
  footer: string | null
  /** One thing to be noticed first, in the box under the headline cards. */
  highlight: { title: string; text: string } | null
  /** The agreed terms of a final offer, as a list. */
  terms: { title: string; lede: string; rows: { k: string; text: string }[] } | null
  /** When incentive is paid, after the words "Incentive is paid"; null: once the order is dispatched. */
  paidWhen: string | null
  /** A line about the target beside the sample months (a different target for a first period, say). */
  targetNote: string | null
  /** The year of service whose top amounts apply today, when the page gives a later year's; null: the same year. Words only: the worked months do not use it. */
  capsTodayYearId: number | null
}

export type Bonus = { title: string; lede: string; cards: { label: string; value: string; sub: string }[]; rows: { k: string; text: string }[] }

export type Letter = { title: string; paras: string[]; sign: string }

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
/** A sentence of the page's words: placeholders are checked now, so a typo never reaches the screen. */
const words = (v: unknown, where: string): string => {
  const t = typeof v === 'string' && v.trim() ? v.trim() : fail(`${where} must be some words`)
  if (t.length > 10000) fail(`${where} is too long`)
  return checkedText(t, where)
}
const optWords = (v: unknown, where: string): string | null => (v == null || v === '' ? null : words(v, where))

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
      teamTotalLakh: r.teamTotalLakh == null ? null : lakhNumber(r.teamTotalLakh, `month ${i + 1} whole-team sales`),
    }
  })
  const todayTeam = p.todayTeam == null ? null : (() => {
    const t = obj(p.todayTeam, "today's team scheme")
    const line = whole(t.line, "today's team line")
    const slabs = list(t.slabs, "today's team rates", 1, 10).map((x, i) => {
      const q = obj(x, `today's team rate ${i + 1}`)
      return { from: whole(q.from, `today's team rate ${i + 1} start`), bp: whole(q.bp, `today's team rate ${i + 1}`, 10000) }
    })
    if (slabs.some((x, i) => x.from < line || (i > 0 && x.from <= slabs[i - 1].from))) fail("today's team rates must start at the line and rise")
    return { line, slabs, shortBelow: whole(t.shortBelow ?? 0, "today's shortfall line"), shortBp: whole(t.shortBp ?? 0, "today's shortfall rate", 10000) }
  })()
  if (todayTeam && months.some(m => m.teamTotalLakh === null)) fail("every month needs the whole team's sales when today is a team scheme")

  const header = p.header == null ? null : (() => {
    const h = obj(p.header, 'the header')
    return { eyebrow: optWords(h.eyebrow, 'the eyebrow') ?? '', title: words(h.title, 'the title'), lead: optWords(h.lead, 'the lead') ?? '' }
  })()
  const goal = p.goal == null ? null : (() => {
    const g = obj(p.goal, 'the goal')
    return { label: optWords(g.label, 'the goal label') ?? 'Your goal', value: words(g.value, 'the goal'), sub: optWords(g.sub, 'the goal note') ?? '' }
  })()
  const hearts: StructureDoc['hearts'] = {}
  if (p.hearts != null) {
    const h = obj(p.hearts, 'the section lines')
    for (const key of HEART_KEYS) {
      const t = optWords(h[key], `the line for ${key}`)
      if (t) hearts[key] = t
    }
  }
  const role = p.role == null ? null : (() => {
    const r = obj(p.role, 'the role')
    return { title: words(r.title, 'the role title'), line: optWords(r.line, 'the role line') ?? '' }
  })()
  const pay = p.pay == null ? null : (() => {
    const f = obj(p.pay, 'the pay')
    return { oldFixed: whole(f.oldFixed, 'today\'s fixed pay'), newFixed: whole(f.newFixed, 'the new fixed pay'), deduction: whole(f.deduction ?? 0, 'the deduction') }
  })()
  const meaning: StructureDoc['meaning'] = {}
  if (p.meaning != null) {
    const m = obj(p.meaning, 'the change notes')
    for (const key of CHANGE_KEYS) {
      if (m[key] == null) continue
      const e = obj(m[key], `the note on ${key}`)
      const tone: Tone = e.tone === 'same' || e.tone === 'note' ? e.tone : 'up'
      meaning[key] = { tone, text: words(e.text, `the note on ${key}`) }
    }
  }
  const typicalYear = p.typicalYear == null ? null : (() => {
    const t = obj(p.typicalYear, 'the typical year')
    const weights = list(t.weights, 'the typical-year weights', months.length, months.length).map((w, i) => whole(w, `typical-year weight ${i + 1}`, 100))
    if (weights.reduce((a, b) => a + b, 0) === 0) fail('the typical-year weights add up to nothing')
    return { weights, caption: optWords(t.caption, 'the typical-year caption') ?? '' }
  })()
  const levers = list(p.levers ?? [], 'the earn-more cards', 0, 6).map((l, i) => {
    const r = obj(l, `earn-more card ${i + 1}`)
    return {
      tag: optWords(r.tag, `earn-more card ${i + 1} tag`) ?? '', title: words(r.title, `earn-more card ${i + 1} title`), text: words(r.text, `earn-more card ${i + 1} text`),
      figure: optWords(r.figure, `earn-more card ${i + 1} figure`) ?? '', note: optWords(r.note, `earn-more card ${i + 1} note`) ?? '',
    }
  })
  const expect = p.expect == null ? null : (() => {
    const e = obj(p.expect, 'what we expect')
    return {
      lede: optWords(e.lede, 'the expectations lead') ?? '',
      rows: list(e.rows, 'the expectation rows', 1, 20).map((r, i) => {
        const q = obj(r, `expectation ${i + 1}`)
        return { k: words(q.k, `expectation ${i + 1} name`), text: words(q.text, `expectation ${i + 1} text`) }
      }),
    }
  })()
  const pods = p.pods == null ? null : (() => {
    const e = obj(p.pods, 'working together')
    return {
      lede: optWords(e.lede, 'the working-together lead') ?? '',
      ladder: list(e.ladder ?? [], 'the steps of who steps in', 0, 6).map((r, i) => {
        const q = obj(r, `step ${i + 1} of who steps in`)
        return { who: words(q.who, `step ${i + 1} of who steps in: who`), when: words(q.when, `step ${i + 1} of who steps in: when`) }
      }),
      rows: list(e.rows ?? [], 'the working-together rows', 0, 20).map((r, i) => {
        const q = obj(r, `working-together row ${i + 1}`)
        return { k: words(q.k, `working-together row ${i + 1} name`), text: words(q.text, `working-together row ${i + 1} text`) }
      }),
    }
  })()
  const growth = p.growth == null ? null : (() => {
    const g = obj(p.growth, 'growth')
    return {
      lede: optWords(g.lede, 'the growth lead') ?? '',
      steps: list(g.steps ?? [], 'the growth steps', 0, 6).map((s, i) => {
        const q = obj(s, `growth step ${i + 1}`)
        return { when: words(q.when, `growth step ${i + 1} name`), amount: optWords(q.amount, `growth step ${i + 1} amount`) ?? '', text: optWords(q.text, `growth step ${i + 1} text`) ?? '', now: q.now === true }
      }),
      commitments: list(g.commitments ?? [], 'the commitments', 0, 6).map((c, i) => words(c, `commitment ${i + 1}`)),
      commitment: optWords(g.commitment, 'the commitment paragraph') ?? '',
    }
  })()

  const letter = (v: unknown, where: string): Letter | null => {
    if (v == null) return null
    const q = obj(v, where)
    return { title: words(q.title, `${where}: title`), paras: list(q.paras, `${where}: paragraphs`, 1, 8).map((t, i) => words(t, `${where}: paragraph ${i + 1}`)), sign: optWords(q.sign, `${where}: sign-off`) ?? '' }
  }

  return {
    yearId, overrides, compareToday: p.compareToday === true, todayTeam, months,
    header, goal, hearts, role, pay, meaning,
    goodToKnow: list(p.goodToKnow ?? [], 'the good-to-know list', 0, 10).map((g, i) => words(g, `good-to-know ${i + 1}`)),
    sizesLakh: list(p.sizesLakh ?? [], 'the order sizes', 0, 10).map((v, i) => lakhNumber(v, `order size ${i + 1}`)),
    typicalYear, levers, expect, pods, growth,
    owner: letter(p.owner, 'the owner section'), closing: letter(p.closing, 'the closing note'),
    invite: letter(p.invite, 'the invitation'), welcome: optWords(p.welcome, 'the welcome line'),
    bonus: p.bonus == null ? null : (() => {
      const b = obj(p.bonus, 'the bonus section')
      return {
        title: words(b.title, 'the bonus title'), lede: optWords(b.lede, 'the bonus lead') ?? '',
        cards: list(b.cards, 'the bonus figures', 1, 4).map((c, i) => { const q = obj(c, `bonus figure ${i + 1}`); return { label: words(q.label, `bonus figure ${i + 1} label`), value: words(q.value, `bonus figure ${i + 1} value`), sub: optWords(q.sub, `bonus figure ${i + 1} note`) ?? '' } }),
        rows: list(b.rows ?? [], 'the bonus rules', 0, 10).map((r, i) => { const q = obj(r, `bonus rule ${i + 1}`); return { k: words(q.k, `bonus rule ${i + 1} name`), text: words(q.text, `bonus rule ${i + 1} text`) } }),
      }
    })(),
    footer: optWords(p.footer, 'the footer'),
    highlight: p.highlight == null ? null : (() => {
      const h = obj(p.highlight, 'the highlight')
      return { title: words(h.title, 'the highlight title'), text: words(h.text, 'the highlight text') }
    })(),
    terms: p.terms == null ? null : (() => {
      const t = obj(p.terms, 'the terms')
      return {
        title: words(t.title, 'the terms title'), lede: optWords(t.lede, 'the terms lead') ?? '',
        rows: list(t.rows, 'the terms list', 1, 30).map((r, i) => { const q = obj(r, `term ${i + 1}`); return { k: words(q.k, `term ${i + 1} name`), text: words(q.text, `term ${i + 1} text`) } }),
      }
    })(),
    paidWhen: optWords(p.paidWhen, 'when incentive is paid'),
    targetNote: optWords(p.targetNote, 'the target note'),
    capsTodayYearId: p.capsTodayYearId == null ? null : (() => {
      const y = rules.years.find(x => x.id === p.capsTodayYearId)
      if (!y) throw new SeniorRulesError('the year of today\'s top amounts is not in the rule set')
      return y.id
    })(),
  }
}

/** The settings this page is drawn with before any adjusting: the shared rule set's, with the page's own figures over them. The team reward is part of every page. */
export function structureSettings(rules: SeniorRules, doc: StructureDoc): SeniorSettings {
  return { ...defaultSettings(rules), ...doc.overrides, teamOn: true }
}

/** One month as the engine's input, with the given settings. */
export function monthInput(doc: StructureDoc, month: StructureMonth, settings: SeniorSettings): SeniorInput {
  return {
    yearId: doc.yearId,
    orders: month.orders.map(o => ({ typeId: o.typeId, rupees: lakhToRupees(o.lakh), converted: o.converted })),
    juniors: month.juniors.map(j => ({ name: j.name, orders: j.orders.map(lakhToRupees) })),
    settings,
  }
}

export function structureInput(rules: SeniorRules, doc: StructureDoc, month: StructureMonth): SeniorInput {
  return monthInput(doc, month, structureSettings(rules, doc))
}

/** One worked month, with the rule set's own figures and the page's overrides. */
export function structureMonth(rules: SeniorRules, doc: StructureDoc, month: StructureMonth): SeniorResult {
  return calculateSenior(rules, structureInput(rules, doc, month))
}

/** The smallest junior order (rupees) on which the team reward cap starts to bind: the order value at which the reward equals the cap. 0 when there is no cap or no rate. */
export function teamCapBindsAbove(settings: Pick<SeniorSettings, 'teamCapPerOrder' | 'teamRateBp'>): number {
  return settings.teamCapPerOrder > 0 && settings.teamRateBp > 0 ? Math.round((settings.teamCapPerOrder * 10000) / settings.teamRateBp) : 0
}

/** Today's incentive under a team scheme for a month whose whole team sold `total` rupees. `net` can be below zero (a shortfall with nothing earned). */
export function teamToday(t: TodayTeam, total: number): { total: number; above: number; rateBp: number; incentive: number; short: number; deduction: number; net: number } {
  const step = [...t.slabs].reverse().find(x => total > x.from)
  const above = step ? total - t.line : 0
  const incentive = step ? ofRate(above, step.bp) : 0
  const short = Math.max(0, t.shortBelow - total)
  const deduction = ofRate(short, t.shortBp)
  return { total, above, rateBp: step?.bp ?? 0, incentive, short, deduction, net: incentive - deduction }
}

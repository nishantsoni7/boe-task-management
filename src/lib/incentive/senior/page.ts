/**
 * The MODEL of a structure page: everything the screen draws, worked out from the stored page (structure.ts), the
 * shared rule set (rules.ts) and the FIGURES in use (figures.ts), by the same engine as the calculator. Pure, so a
 * test can drive it. The screen formats and lays out; it decides nothing and holds no figure.
 *
 * Because every number, every table and every placeholder in the stored words is computed here from the figures in
 * use, changing a figure (the owner's "Adjust figures" panel) changes the whole page together.
 *
 * NO scheme value is in this file. Order sizes, example months, weights and every word come from the stored page; the
 * only constants are unit sizes (a lakh) and one illustration rule: the "big-month" example compares a month a tenth
 * of the way under the line with one a tenth over it, split into three equal orders.
 */
import { calculateSenior, lakhToRupees, ofRate, RUPEES_PER_LAKH, type LineResult, type SeniorResult, type SeniorSettings, type TeamJunior } from './calculate'
import { applyFigures, showsPay, type Figures } from './figures'
import { bandText, inr, oldRatesText, pct, shortMoney } from './format'
import type { SeniorRules } from './rules'
import { monthInput, teamCapBindsAbove, teamToday, type Bonus, type ChangeKey, type Letter, type StructureDoc, type Tone } from './structure'
import { fillTokens, type Tokens } from './tokens'

export type PageOrder = { lakh: number; reduced: boolean; converted: boolean }
export type PageMonth = {
  index: number
  label: string
  orders: PageOrder[]
  juniors: number[] // each junior's month, in lakh
  r: SeniorResult
  total: number
  bandLabel: string
  cap: number
  stepApplies: boolean
  today: number // in hand (or the incentive alone, on a page without fixed pay)
  next: number // the new structure without the team reward
  withTeam: number
  gain: number
  split: { fixed: number; incentive: number; team: number }
  /** The new fixed pay in hand (0 on an incentive-only page); with incentive and team reward it makes withTeam. */
  salary: number
  /** Today worked on the whole team's total, on a page whose today is a team scheme. */
  todayTeam: ReturnType<typeof teamToday> | null
}
export type TypicalYear = { today: number; next: number; withTeam: number; gain: number; pct: number; split: { fixed: number; incentive: number; team: number }; caption: string }
export type Stat = { key: 'goal' | 'fixed' | 'rate' | 'team' | 'role'; label: string; value: string; sub: string; pill?: string }
export type SectionId = 'top' | 'terms' | 'changes' | 'works' | 'earn' | 'bonus' | 'owner' | 'expect' | 'pods' | 'growth' | 'note'

export type PageModel = {
  rules: SeniorRules // the shared rules with the figures over them
  settings: SeniorSettings
  yearLabel: string
  showPay: boolean
  compare: boolean
  tokens: Tokens
  header: { eyebrow: string; title: string; lead: string }
  /** One short line in the owner's voice under a section's heading, filled. */
  hearts: Partial<Record<SectionId, string>>
  /** The owner's sign-off, to sign the note at the top. */
  sign: string
  stats: Stat[]
  typical: TypicalYear | null
  changes: { key: ChangeKey; label: string; today: string; next: string; meaning: { tone: Tone; text: string } | null }[]
  steps: { title: string; text: string; example: string }[]
  caps: { band: string; range: string; cap: number }[]
  sizes: { heads: { top: string; sub: string }[]; rows: { label: string; cells: string[] }[] } | null
  teamRules: string[]
  goodToKnow: string[]
  months: PageMonth[]
  hasReduced: boolean
  levers: { tag: string; title: string; text: string; figure: string; note: string }[]
  expect: { lede: string; rows: { k: string; text: string }[] } | null
  pods: { lede: string; ladder: { who: string; when: string }[]; rows: { k: string; text: string }[] } | null
  growth: { lede: string; steps: { when: string; amount: string; text: string; now: boolean }[]; commitments: string[]; commitment: string } | null
  owner: Letter | null
  closing: Letter | null
  invite: Letter | null
  welcome: string | null
  bonus: Bonus | null
  footer: string | null
  highlight: { title: string; text: string } | null
  terms: { title: string; lede: string; rows: { k: string; text: string }[] } | null
  /** When incentive is paid, after "Incentive is paid"; null: the page's usual words. */
  paidWhen: string | null
  targetNote: string | null
  sections: { id: SectionId; label: string }[]
}

const lakhText = (lakh: number): string => String(+lakh.toFixed(3))

/** The engine on a made-up month for an illustration: equal orders of the first order type. */
function illustrate(rules: SeniorRules, doc: StructureDoc, settings: SeniorSettings, own: number[], juniors: number[][]): SeniorResult {
  const typeId = rules.orderTypes[0].id
  return calculateSenior(rules, {
    yearId: doc.yearId,
    orders: own.map(v => ({ typeId, rupees: v })),
    juniors: juniors.map((orders, i) => ({ name: `Junior ${i + 1}`, orders })),
    settings,
  })
}

const threeEqual = (total: number): number[] => {
  const a = Math.floor(total / 3)
  return [a, a, total - 2 * a]
}

export function buildPage(baseRules: SeniorRules, doc: StructureDoc, figures: Figures, fallbackTitle: string): PageModel {
  const { rules, settings } = applyFigures(baseRules, doc, figures)
  const year = rules.years.find(y => y.id === doc.yearId) ?? rules.years[0]
  const showPay = showsPay(figures)
  const compare = doc.compareToday
  const highOld = Math.max(...rules.orderTypes.map(t => t.oldRateBp))
  const reducedType = (id: string): boolean => (rules.orderTypes.find(t => t.id === id)?.oldRateBp ?? highOld) < highOld

  // ── months, worked by the engine ──
  const months: PageMonth[] = doc.months.map((m, i) => {
    const r = calculateSenior(rules, monthInput(doc, m, settings))
    const tt = doc.todayTeam && m.teamTotalLakh !== null ? teamToday(doc.todayTeam, lakhToRupees(m.teamTotalLakh)) : null
    const todayIncentive = tt ? tt.net : r.pay.oldIncentive
    const today = (showPay ? r.pay.oldFixed : 0) + todayIncentive
    const withTeam = showPay ? r.pay.newInHand : r.pay.newIncentive
    return {
      index: i + 1,
      label: m.label,
      orders: m.orders.map(o => ({ lakh: o.lakh, reduced: compare && !tt && reducedType(o.typeId), converted: o.converted })),
      juniors: m.juniors.map(j => j.orders.reduce((a, b) => a + b, 0)),
      r,
      total: r.next.total,
      bandLabel: rules.bands[r.next.bandIndex].label,
      cap: r.next.cap,
      stepApplies: r.next.stepApplies,
      today,
      next: withTeam - r.team.amount,
      withTeam,
      gain: withTeam - today,
      split: { fixed: showPay ? r.pay.fixedDiff : 0, incentive: r.next.incentive - todayIncentive, team: r.team.amount },
      salary: showPay ? r.pay.newFixed : 0,
      todayTeam: tt,
    }
  })

  // ── a typical year: the months weighted (a comparison with today, so only when today is shown) ──
  let typical: Omit<TypicalYear, 'caption'> | null = null
  const ty = compare ? doc.typicalYear : null
  if (ty) {
    const sum = (pick: (m: PageMonth) => number): number => months.reduce((a, m, i) => a + ty.weights[i] * pick(m), 0)
    const today = sum(m => m.today)
    const withTeam = sum(m => m.withTeam)
    const gain = withTeam - today
    typical = {
      today, next: sum(m => m.next), withTeam, gain,
      pct: today > 0 ? Math.round((gain / today) * 100 * 10) / 10 : 0,
      split: { fixed: sum(m => m.split.fixed), incentive: sum(m => m.split.incentive), team: sum(m => m.split.team) },
    }
  }

  // ── illustrations for the placeholders ──
  const lineAt = settings.stepAbove > 0 && settings.stepBp > settings.flatBp
  const delta = Math.max(RUPEES_PER_LAKH, Math.round((settings.stepAbove * 0.1) / RUPEES_PER_LAKH) * RUPEES_PER_LAKH)
  const lowTotal = Math.max(0, settings.stepAbove - delta)
  const highTotal = settings.stepAbove + delta
  const own = { teamOn: false as const }
  const low = lineAt ? illustrate(rules, doc, { ...settings, ...own }, threeEqual(lowTotal), []) : null
  const high = lineAt ? illustrate(rules, doc, { ...settings, ...own }, threeEqual(highTotal), []) : null
  const teamAmount = (orders: number[][]): number => illustrate(rules, doc, settings, [], orders).team.amount
  const caps = year.caps
  const bindsAbove = teamCapBindsAbove(settings)
  const avg = ty ? months.reduce((a, m, i) => a + ty.weights[i] * m.total, 0) / ty.weights.reduce((a, b) => a + b, 0) : 0

  // teamOrderMin is a bridge: an older page may still name it; it now means the same line as teamMin
  const tokens: Tokens = {
    target: shortMoney(settings.newTarget), oldTarget: shortMoney(year.oldTarget),
    newFixed: inr(figures.newFixed), oldFixed: inr(figures.oldFixed), deduction: inr(figures.deduction),
    newInHandFixed: inr(Math.max(0, figures.newFixed - figures.deduction)), fixedGain: inr(Math.abs(figures.newFixed - figures.oldFixed)),
    flatRate: pct(settings.flatBp), stepRate: pct(settings.stepBp), stepAbove: shortMoney(settings.stepAbove),
    teamRate: pct(settings.teamRateBp), teamMin: shortMoney(settings.teamJuniorMin), teamOrderMin: shortMoney(settings.teamJuniorMin), teamCap: settings.teamCapPerOrder > 0 ? inr(settings.teamCapPerOrder) : 'no limit',
    teamCapAbove: bindsAbove > 0 ? shortMoney(bindsAbove) : '',
    capLow: inr(Math.min(...caps)), capTop: inr(Math.max(...caps)),
    stepLowTotal: low ? shortMoney(lowTotal) : '', stepLow: low ? inr(low.next.incentive) : '',
    stepHighTotal: high ? shortMoney(highTotal) : '', stepHigh: high ? inr(high.next.incentive) : '',
    // the names are older than the rule: a junior month of 2x, 3x the line, and two juniors at 2x (the line itself earns nothing)
    teamAtLine: inr(teamAmount([[settings.teamJuniorMin * 2]])),
    teamAtDouble: inr(teamAmount([[settings.teamJuniorMin * 3]])),
    teamTwoAtLine: inr(teamAmount([[settings.teamJuniorMin * 2], [settings.teamJuniorMin * 2]])),
    typicalOld: typical ? inr(typical.today) : '', typicalNew: typical ? inr(typical.next) : '', typicalTeam: typical ? inr(typical.withTeam) : '',
    typicalGain: typical ? inr(typical.gain) : '', typicalGainPct: typical ? `${typical.pct}%` : '',
    avgMonth: ty ? shortMoney(Math.round(avg / (5 * RUPEES_PER_LAKH)) * 5 * RUPEES_PER_LAKH) : '',
  }
  const say = (t: string): string => fillTokens(t, tokens)

  // ── the cards at the top ──
  const stats: Stat[] = []
  if (doc.goal) stats.push({ key: 'goal', label: say(doc.goal.label), value: say(doc.goal.value), sub: say(doc.goal.sub) })
  if (showPay) {
    stats.push({ key: 'fixed', label: 'Fixed salary', value: inr(figures.newFixed), sub: `every month, up from ${inr(figures.oldFixed)}`, pill: figures.newFixed > figures.oldFixed ? `+${inr(figures.newFixed - figures.oldFixed)} a month` : undefined })
  }
  stats.push({
    key: 'rate', label: 'Incentive rate',
    value: settings.stepBp > settings.flatBp ? `${pct(settings.flatBp)} → ${pct(settings.stepBp)}` : pct(settings.flatBp),
    sub: settings.stepBp > settings.flatBp
      ? `on every order above ${shortMoney(settings.newTarget)} a month; ${pct(settings.stepBp)} on every order in a month above ${shortMoney(settings.stepAbove)}`
      : `on every order above ${shortMoney(settings.newTarget)} a month`,
  })
  stats.push({
    key: 'team', label: 'Team reward', value: pct(settings.teamRateBp),
    sub: `of each junior\'s sales above ${shortMoney(settings.teamJuniorMin)} in the month${settings.teamCapPerOrder > 0 ? `, up to ${inr(settings.teamCapPerOrder)} each` : ''}`,
  })
  if (doc.role) stats.push({ key: 'role', label: 'Your role', value: say(doc.role.title), sub: say(doc.role.line) })

  // ── the change table ──
  const minCap = Math.min(...caps)
  const maxCap = Math.max(...caps)
  const changes: PageModel['changes'] = []
  const addChange = (key: ChangeKey, label: string, today: string, next: string): void => {
    const m = doc.meaning[key]
    changes.push({ key, label, today, next, meaning: m ? { tone: m.tone, text: say(m.text) } : null })
  }
  if (showPay) {
    addChange('fixed', 'Fixed salary', inr(figures.oldFixed),
      figures.deduction > 0 ? `${inr(figures.newFixed)} (${inr(figures.newFixed - figures.deduction)} after the standard ${inr(figures.deduction)} deduction)` : inr(figures.newFixed))
  }
  const team = doc.todayTeam
  const teamSteps = team ? team.slabs.map(x => `${pct(x.bp)} above ${shortMoney(x.from)}`).join('; ') : ''
  addChange('rate', 'Incentive rate', team ? `On the whole sales team's sales above ${shortMoney(team.line)}` : oldRatesText(rules), `${pct(settings.flatBp)} on every order, whatever the client type`)
  addChange('target', 'Monthly target', team ? `${shortMoney(team.line)} of the whole sales team's sales${team.shortBp > 0 && team.shortBelow > 0 ? `; below ${shortMoney(team.shortBelow)}, ${pct(team.shortBp)} of the shortfall comes off` : ''}` : shortMoney(year.oldTarget), `${shortMoney(settings.newTarget)} (also the minimum sales)`)
  addChange('big', 'Big months', team ? teamSteps : 'The same rate every month', settings.stepBp > settings.flatBp ? `${pct(settings.stepBp)} on every order in a month above ${shortMoney(settings.stepAbove)}` : 'No higher rate')
  const before = rules.years.find(y => y.id === doc.capsTodayYearId)?.caps
  addChange('caps', 'Top amount on one order', team ? '–' : `${inr(before ? Math.min(...before) : minCap)} to ${inr(before ? Math.max(...before) : maxCap)}, by band`, `${team || before ? `${inr(minCap)} to ${inr(maxCap)}, rising with your band` : 'The same, rising with your band'} (${year.label} of service)`)
  addChange('team', 'When your juniors sell', '–',
    `${pct(settings.teamRateBp)} of each junior\'s sales above ${shortMoney(settings.teamJuniorMin)} in the month${settings.teamCapPerOrder > 0 ? `; up to ${inr(settings.teamCapPerOrder)} on each order` : ''}`)

  // ── how it works ──
  // the worked example: the first month that goes past the target, so it shows both what is absorbed and what earns
  const first = months.find(m => m.r.next.lines.some(l => !l.converted && l.eligible > 0))
  const sumOf = (ls: LineResult[], pick: (l: LineResult) => number): number => ls.reduce((a, l) => a + pick(l), 0)
  const steps: PageModel['steps'] = []
  {
    const ls = first?.r.next.lines ?? []
    const absorbed = sumOf(ls, l => l.absorbed)
    const eligible = sumOf(ls, l => l.eligible)
    const clean = first && !first.stepApplies && ls.every(l => !l.capped && !l.converted)
    steps.push({
      title: 'Reach your target',
      text: `Your orders build your ${shortMoney(settings.newTarget)} target first, in the order their first advance payment came. Every rupee beyond it earns you incentive.`,
      example: first && absorbed > 0 ? `Orders of ${first.orders.filter(o => !o.converted).map(o => lakhText(o.lakh)).join(' + ')}: the first ${shortMoney(absorbed)} builds your target, and ${shortMoney(eligible)} earns.` : '',
    })
    steps.push({
      title: `Earn ${pct(settings.flatBp)} on the rest`,
      text: `Every rupee above the target earns ${pct(settings.flatBp)} of net order value, whatever the client type.`,
      example: first && clean && eligible > 0 ? `${shortMoney(eligible)} × ${pct(settings.flatBp)} = ${inr(sumOf(ls, l => l.paid))}.` : '',
    })
    if (lineAt && low && high) {
      steps.push({
        title: 'Go for a big month',
        text: `Cross ${shortMoney(settings.stepAbove)} of net sales in a month and every order of that month earns ${pct(settings.stepBp)}.`,
        example: `A ${shortMoney(lowTotal)} month: ${inr(low.next.incentive)}. A ${shortMoney(highTotal)} month: ${inr(high.next.incentive)}.`,
      })
    }
    steps.push({
      title: 'Bigger months, bigger orders',
      text: "Each order earns up to the top amount for your month's band, and the top amount rises as your month grows. Incentive is paid " + (doc.paidWhen ? say(doc.paidWhen) : 'once the order is dispatched') + '.',
      example: high ? `A ${shortMoney(highTotal)} month: one order earns up to ${inr(high.next.cap)}.` : '',
    })
  }

  // ── caps by band, and what one order earns by size ──
  const bands = rules.bands
  const capRows = bands.map((b, i) => ({ band: b.label, range: bandText(rules, i), cap: year.caps[i] }))
  let sizes: PageModel['sizes'] = null
  if (doc.sizesLakh.length > 0) {
    // one column for every band, at the rate its months earn; a band that the big-month line cuts through gets both rates
    const cols = bands.flatMap((b, i) => {
      const next = bands[i + 1]?.from ?? Infinity
      if (b.from >= settings.stepAbove) return [{ bp: settings.stepBp, band: i }]
      if (next - 1 <= settings.stepAbove) return [{ bp: settings.flatBp, band: i }]
      return [{ bp: settings.flatBp, band: i }, { bp: settings.stepBp, band: i }]
    })
    sizes = {
      heads: cols.map(c => ({ top: `In a ${pct(c.bp)} month`, sub: bandText(rules, c.band) })),
      rows: doc.sizesLakh.map(v => {
        const rupees = Math.round(v * RUPEES_PER_LAKH)
        return {
          label: shortMoney(rupees),
          cells: cols.map(c => {
            const top = bands[c.band + 1]?.from
            if (top !== undefined && rupees >= top) return '–'
            const raw = ofRate(rupees, c.bp)
            const cap = year.caps[c.band]
            return inr(Math.min(raw, cap)) + (raw > cap ? '*' : '')
          }),
        }
      }),
    }
  }

  // ── the team box and the rules that apply every month ──
  const teamRules = [
    `${pct(settings.teamRateBp)} of the part of each junior\'s month above ${shortMoney(settings.teamJuniorMin)}.`,
    settings.teamCapPerOrder > 0
      ? `Up to ${inr(settings.teamCapPerOrder)} from any one junior order${bindsAbove > 0 ? `, reached once ${shortMoney(bindsAbove)} of one order is above the line` : ''}.`
      : 'No upper limit on any junior order.',
    `Two juniors at ${shortMoney(settings.teamJuniorMin * 2)} each add ${inr(teamAmount([[settings.teamJuniorMin * 2], [settings.teamJuniorMin * 2]]))} a month.`,
  ]
  const goodToKnow = [
    ...doc.goodToKnow.map(say),
    "Your target, band and big-month line come from your own orders; your juniors' sales reward you separately, through the team reward.",
    'Orders that management converts are kept outside your incentive and your month total.',
  ]

  // ── the rest of the stored words, filled ──
  const sections: PageModel['sections'] = [{ id: 'top', label: 'Overview' }]
  if (doc.terms) sections.push({ id: 'terms', label: 'Agreed terms' })
  if (compare) sections.push({ id: 'changes', label: 'What changes' })
  sections.push({ id: 'works', label: 'How it works' })
  if (months.length > 0) sections.push({ id: 'earn', label: 'What you can earn' })
  if (doc.bonus) sections.push({ id: 'bonus', label: 'Pod bonus' })
  if (doc.owner) sections.push({ id: 'owner', label: 'Your role' })
  if (doc.expect) sections.push({ id: 'expect', label: 'What we expect' })
  if (doc.pods) sections.push({ id: 'pods', label: 'Working together' })
  if (doc.growth) sections.push({ id: 'growth', label: 'Your growth' })
  if (doc.closing) sections.push({ id: 'note', label: 'A note from us' })

  return {
    rules, settings, yearLabel: year.label, showPay, compare, tokens,
    header: { eyebrow: say(doc.header?.eyebrow ?? ''), title: say(doc.header?.title ?? fallbackTitle), lead: say(doc.header?.lead ?? '') },
    hearts: Object.fromEntries(Object.entries(doc.hearts).map(([k, t]) => [k, say(t)])),
    sign: say(doc.closing?.sign || doc.owner?.sign || ''),
    stats,
    typical: typical && { ...typical, caption: say(ty?.caption ?? '') },
    changes, steps, caps: capRows, sizes, teamRules, goodToKnow, months,
    hasReduced: months.some(m => m.orders.some(o => o.reduced)),
    levers: doc.levers.map(l => ({ tag: say(l.tag), title: say(l.title), text: say(l.text), figure: say(l.figure), note: say(l.note) })),
    expect: doc.expect && { lede: say(doc.expect.lede), rows: doc.expect.rows.map(r => ({ k: say(r.k), text: say(r.text) })) },
    pods: doc.pods && {
      lede: say(doc.pods.lede),
      ladder: doc.pods.ladder.map(r => ({ who: say(r.who), when: say(r.when) })),
      rows: doc.pods.rows.map(r => ({ k: say(r.k), text: say(r.text) })),
    },
    growth: doc.growth && {
      lede: say(doc.growth.lede),
      steps: doc.growth.steps.map(s => ({ when: say(s.when), amount: say(s.amount), text: say(s.text), now: s.now })),
      commitments: doc.growth.commitments.map(say),
      commitment: say(doc.growth.commitment),
    },
    owner: doc.owner && { title: say(doc.owner.title), paras: doc.owner.paras.map(say), sign: say(doc.owner.sign) },
    closing: doc.closing && { title: say(doc.closing.title), paras: doc.closing.paras.map(say), sign: say(doc.closing.sign) },
    invite: doc.invite && { title: say(doc.invite.title), paras: doc.invite.paras.map(say), sign: say(doc.invite.sign) },
    welcome: doc.welcome ? say(doc.welcome) : null,
    bonus: doc.bonus && {
      title: say(doc.bonus.title), lede: say(doc.bonus.lede),
      cards: doc.bonus.cards.map(c => ({ label: say(c.label), value: say(c.value), sub: say(c.sub) })),
      rows: doc.bonus.rows.map(r => ({ k: say(r.k), text: say(r.text) })),
    },
    footer: doc.footer ? say(doc.footer) : null,
    highlight: doc.highlight && { title: say(doc.highlight.title), text: say(doc.highlight.text) },
    terms: doc.terms && { title: say(doc.terms.title), lede: say(doc.terms.lede), rows: doc.terms.rows.map(r => ({ k: say(r.k), text: say(r.text) })) },
    paidWhen: doc.paidWhen ? say(doc.paidWhen) : null,
    targetNote: doc.targetNote ? say(doc.targetNote) : null,
    sections,
  }
}

export type { TeamJunior, LineResult }

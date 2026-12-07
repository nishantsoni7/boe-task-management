// Pricing > Training asks what it needs to know (owner, 6 Dec 2026: "it should study each shared pricing ... and ask the right
// set of questions"). Step A: fixed rules read a taught product and list what it leaves unsaid; a person answers in one box or
// says "Not needed for this product". An answer never moves a price by itself: a fact (a size, a wood, what a row is) only
// fills a blank and the case stays submitted (pricing_training_answer, 20270918000000). Only turning a cane amount into
// square feet at the Rates price changes a price, and that is shown old against new and pressed by a person. No AI here.

import type { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { KIND_LABEL, caseForm, num, toLine, totals, workCase, type Kind, type Line } from './doc'
import { newCalc, panelArea, type Calc } from './calc'
import { PRODUCT_KINDS, guessKind, guessPart, isPart, productKind, type ReviewCase, type ReviewLine } from './parts'
import { fetchCase, saveCase, sendMessage, submitCase, TrainingError, type AnswerFacts, type CaseFull } from './api'
import { AMOUNT_FAR, GROUP_LABEL, groupOf, isGroup, usualAmounts } from './learn'

type Supabase = ReturnType<typeof createClient>

/** Most useful first: what stops a price being worked out for another size comes before what only explains it. 'material' and
 *  'usual' are the questions Training proposed and the admin approved (learn.ts); 'own' are the admin's own. */
export const ASK_ORDER = ['cane', 'frame', 'size', 'wood', 'what', 'material', 'usual', 'amount', 'pct', 'own'] as const
export type AskType = (typeof ASK_ORDER)[number]
/** The standing questions: fixed rules, each with a switch on the Questions page. */
export const BUILTIN_TYPES = ['cane', 'frame', 'size', 'wood', 'what', 'amount', 'pct'] as const
export const DIMS = ['width_in', 'depth_in', 'height_in'] as const
export type Dim = (typeof DIMS)[number]
export const DIM_LABEL: Record<Dim, string> = { width_in: 'Width', depth_in: 'Depth', height_in: 'Height' }
/** One question about one case. `key` is what the answer is kept under, so an answered question is never asked again. */
export type Ask = { key: string; type: AskType; text: string; why: string; line?: ReviewLine; chips?: string[]; missing?: Dim[]; own?: Question }
/** One row of the admin's question list (20270919000000). A built-in row (key = its rule) carries only the on/off switch; a question
 *  of the admin's own carries its words, the kind of product it is for (null: every kind) and how it is answered. A proposal the
 *  admin decided (20270920000000) carries its `rule` and the `part` it is about; `active` false is a declined one. */
export type Question = { key: string; builtin: boolean; family: string | null; ask: string | null; answer: 'number' | 'text' | 'yesno'; unit: string | null; active: boolean; rule?: 'part' | 'material' | null; part?: string | null }
/** What each built-in question is, for the admin's list. */
export const BUILTIN: Record<(typeof BUILTIN_TYPES)[number], { title: string; when: string }> = {
  cane: { title: 'How big is the cane?', when: 'A cane row is typed as one amount, not by the square foot.' },
  frame: { title: 'How many kg does the metal frame weigh?', when: 'A metal frame is typed as one amount, not by weight.' },
  size: { title: 'What is the size of this product?', when: 'Width, depth or height is empty.' },
  wood: { title: 'Which wood is the structure made of?', when: 'A wooden structure names no wood.' },
  what: { title: 'What does this row cover?', when: 'A row is only called Other, Back, Seat, Top, Legs or Base.' },
  amount: { title: 'Is this amount right?', when: `A row is ${AMOUNT_FAR} times above or below what the same row usually is on that kind of product.` },
  pct: { title: 'Why is this percentage different?', when: 'Overhead or margin differs from what most submitted products use.' },
}
/** The kind a question goes by: the one a person chose, or what the name says until someone does (as the case page shows it). */
export const kindOf = (c: Pick<ReviewCase, 'family' | 'name'>): string => productKind(c.family) || guessKind(c.name)
export const kindLabel = (family: string | null): string => (family ? PRODUCT_KINDS.find(k => k.type === family)?.label ?? family : 'Every kind')
/** The percentage most submitted cases use, when at least three agree; and the usual amount of a row (learn.ts usualAmounts). */
export type Usual = Partial<Record<'overhead' | 'margin', number>> & { amounts?: Record<string, number> }

const low = (s: string) => s.trim().toLowerCase()
const bySqFt = (l: ReviewLine) => l.calc_type === 'panel' || (/sq\.?\s*ft/i.test(l.unit ?? '') && l.quantity !== null && l.rate !== null)
const isCane = (l: ReviewLine) => l.part === 'cane' || (!l.part && guessPart(l) === 'cane')
const isFrame = (l: ReviewLine) => l.kind === 'metal' || /metal frame|ms frame|iron frame|metal structure/.test(low(`${l.element} ${l.material ?? ''}`))
const weighed = (l: ReviewLine) => l.calc_type === 'metal' || (/kg/i.test(l.unit ?? '') && l.quantity !== null)
/** A row name that does not say what was paid for, with the usual answers to offer. */
const VAGUE: Record<string, string[]> = { other: [], others: [], misc: [], miscellaneous: [], back: ['Cane', 'Upholstery', 'Wood'], seat: ['Cushion', 'Upholstery', 'Cane', 'Wood'], top: ['Wood', 'Stone', 'Glass'], legs: ['Wood', 'Metal'], base: ['Wood', 'Metal'] }

export function usualPct(cases: readonly ReviewCase[]): Usual {
  const out: Usual = {}
  for (const kind of ['overhead', 'margin'] as const) {
    const counts = new Map<number, number>()
    for (const c of cases) if (c.status === 'submitted') for (const l of c.lines) {
      const p = l.kind === kind && l.calc_type === 'percent' ? num(l.pct) : null
      if (p !== null) counts.set(p, (counts.get(p) ?? 0) + 1)
    }
    const [first, second] = [...counts].sort((a, b) => b[1] - a[1])
    if (first && first[1] >= 3 && first[1] > (second?.[1] ?? 0)) out[kind] = first[0]
  }
  return out
}

/** What this case leaves unsaid, most useful first. Nothing before 20270918000000 is applied (the read then carries no answers). */
export function questions(c: ReviewCase, usual: Usual = {}, list: readonly Question[] = []): Ask[] {
  if (!c.answers) return []
  const out: Ask[] = []
  const off = new Set(list.filter(q => q.builtin && !q.active).map(q => q.key))
  // What Training proposed and the admin approved, for this kind of product.
  const kind = kindOf(c), products = `${kindLabel(kind).toLowerCase()} products`
  const rules = list.filter(q => !q.builtin && q.rule && q.active && q.family === kind && isGroup(q.part))
  const named = new Set(rules.filter(q => q.rule === 'material').map(q => q.part))
  // A row's key is its rule and its name; the second row of the same name in a case gets "#2", counted over every row so
  // answering one never renumbers another.
  const nth = new Map<string, number>()
  if (DIMS.some(d => c[d] === null || c[d] === undefined)) {
    out.push({ key: 'size', type: 'size', text: 'What is the size of this product, in inches?', why: 'Without the size, Training cannot compare this price with a bigger or smaller piece.', missing: DIMS.filter(d => c[d] === null || c[d] === undefined) })
  }
  for (const l of c.lines) {
    const name = low(l.element)
    const n = (nth.get(name) ?? 0) + 1
    nth.set(name, n)
    const key = (type: AskType) => `${type}|${name}${n === 1 ? '' : `#${n}`}`
    const el = l.element.trim(), amount = formatINR(Number(l.amount))
    if (isCane(l)) {
      if (!bySqFt(l)) out.push({ key: key('cane'), type: 'cane', line: l, text: `How big is the cane on "${el}"?`, why: `Cane is priced by the square foot. Here it is one amount (${amount}), so Training cannot price the cane on a bigger or smaller piece.` })
    } else if (isFrame(l)) {
      if (!weighed(l)) out.push({ key: key('frame'), type: 'frame', line: l, text: `About how many kg does "${el}" weigh?`, why: `Metal is priced by weight. Here it is one amount (${amount}), so Training cannot tell a light frame from a heavy one.` })
    } else if (l.kind === 'structure') {
      // Only a structure typed as one price: on a cut-list row the wood also sets the rate, so that one is named on the case page.
      if (!l.material && !l.calc_type) out.push({ key: key('wood'), type: 'wood', line: l, text: `Which wood is "${el}" made of?`, why: 'With the wood named, this price can be compared with the same product in another wood.' })
    } else if (l.kind === 'overhead' || l.kind === 'margin') {
      const p = l.calc_type === 'percent' ? num(l.pct) : null, u = usual[l.kind]
      if (p !== null && u !== undefined && p !== u) out.push({ key: key('pct'), type: 'pct', line: l, text: `${KIND_LABEL[l.kind as Kind]} is ${p}% here; most products use ${u}%. Why is this one different?`, why: 'The reason tells Training when a different percentage is right.' })
    } else if (name in VAGUE && !l.material && !isPart(l.part)) {
      const chips = VAGUE[name]
      out.push({ key: key('what'), type: 'what', line: l, chips, text: chips.length ? `What is "${el}" (${amount}) made of?` : `What does "${el}" (${amount}) cover?`, why: `"${el}" alone does not say what was paid for.` })
    }
    // A row called Back or Other is never in a group, so these two never repeat the question above.
    const g = groupOf(l, true), usualAmount = g ? usual.amounts?.[`${kind}|${g}`] : undefined, a = Number(l.amount)
    if (g && named.has(g) && !l.material) out.push({ key: key('material'), type: 'material', line: l, text: `What is "${el}" made of?`, why: `Most ${products} name what their ${GROUP_LABEL[g].toLowerCase()} is made of.` })
    if (usualAmount && a > 0 && (a > usualAmount * AMOUNT_FAR || a < usualAmount / AMOUNT_FAR)) {
      out.push({ key: key('amount'), type: 'amount', line: l, text: `"${el}" is ${amount} here; on most ${products} it is about ${formatINR(usualAmount)}. Why is this one different?`, why: 'The reason tells Training when a much higher or lower amount is right.' })
    }
  }
  for (const r of rules) {
    if (r.rule !== 'part' || !isGroup(r.part) || c.lines.some(l => groupOf(l, true) === r.part)) continue
    out.push({ key: `usual|${r.key}`, type: 'usual', chips: ['It has none'], text: `Most ${products} have a row for "${GROUP_LABEL[r.part]}". This one has none. Where is it priced?`, why: 'Training learned this from the products you taught, and you approved the question.' })
  }
  for (const o of list) {
    if (o.builtin || o.rule || !o.active || !o.ask || (o.family && o.family !== kind)) continue
    out.push({ key: `own|${o.key}`, type: 'own', own: o, text: o.ask, why: `Your own question for ${o.family ? kindLabel(o.family).toLowerCase() + ' products' : 'every product'}.`, chips: o.answer === 'yesno' ? ['Yes', 'No'] : undefined })
  }
  const answers = c.answers
  return out.filter(q => !off.has(q.type) && !(q.key in answers)).sort((a, b) => ASK_ORDER.indexOf(a.type) - ASK_ORDER.indexOf(b.type))
}

export type Waiting = { c: ReviewCase; asks: Ask[] }
/** Every case with a question open, the case with the most useful question first. */
export function waiting(cases: readonly ReviewCase[], list: readonly Question[] = []): Waiting[] {
  const usual: Usual = { ...usualPct(cases), amounts: usualAmounts(cases) }
  return cases.map(c => ({ c, asks: questions(c, usual, list) })).filter(x => x.asks.length)
    .sort((a, b) => ASK_ORDER.indexOf(a.asks[0].type) - ASK_ORDER.indexOf(b.asks[0].type) || a.c.case_no - b.c.case_no)
}

/** What was answered on a case, as it was asked. `again`: forgetting the answer asks the question again. Not so for a size, a wood or
 *  what a row is made of that was typed: that answer is now on the product itself, and is changed there. */
export function answered(c: ReviewCase): { key: string; q: string; a: string; again: boolean }[] {
  return Object.entries(c.answers ?? {}).flatMap(([key, v]) => {
    const o = (v ?? {}) as { q?: unknown; a?: unknown; skip?: unknown }
    return typeof o.q === 'string' ? [{ key, q: o.q, a: o.skip ? 'Not needed for this product' : typeof o.a === 'string' ? o.a : '', again: !!o.skip || !/^(size$|wood\||what\||material\|)/.test(key) }] : []
  })
}

/** What the person typed. A cane panel uses width_in and height_in (its own, in inches) or sqft. */
export type Typed = { text?: string; width_in?: string; depth_in?: string; height_in?: string; kg?: string; sqft?: string }
export type Built = { value: Record<string, unknown>; facts: AnswerFacts | null }
export const skipAnswer = (q: Ask): Built => ({ value: { q: q.text, skip: true }, facts: null })

const caneText = (v: Typed, sqft: number) => (num(v.width_in) && num(v.height_in) ? `${num(v.width_in)} × ${num(v.height_in)} in = ` : '') + `${Math.round(sqft * 100) / 100} sq ft`

/** The answer to keep, or a sentence saying what is missing. A cane answer built here KEEPS the taught price (see caneWorked for the other choice). */
export function buildAnswer(q: Ask, v: Typed): Built | string {
  const row = q.line ? { position: q.line.position, element: q.line.element } : null
  if (q.type === 'size') {
    const size: Partial<Record<Dim, number>> = {}
    for (const d of q.missing ?? []) {
      const x = num(v[d])
      if (x === null || x <= 0 || x >= 1000) return `Give the ${(q.missing ?? []).map(m => DIM_LABEL[m].toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')} in inches.`
      size[d] = x
    }
    return { value: { q: q.text, a: (q.missing ?? []).map(d => `${DIM_LABEL[d]} ${size[d]}`).join(', ') + ' in' }, facts: { size } }
  }
  if (q.type === 'frame') {
    const kg = num(v.kg)
    if (kg === null || kg <= 0 || kg >= 100000) return 'Give the weight in kg.'
    return { value: { q: q.text, a: `${kg} kg`, kg }, facts: null }
  }
  if (q.type === 'cane') {
    const sqft = panelArea({ width: v.width_in ?? '', height: v.height_in ?? '', sqft: v.sqft ?? '' })
    if (sqft === null || sqft >= 1000) return 'Give the width and height of the cane in inches, or its square feet.'
    return { value: { q: q.text, a: `${caneText(v, sqft)}; price kept at ${formatINR(Number(q.line!.amount))}`, sqft: Math.round(sqft * 100) / 100 }, facts: { rows: [{ ...row!, part: 'cane' }] } }
  }
  if (q.type === 'own' && q.own?.answer === 'number') {
    const x = num(v.text)
    if (x === null) return 'Give a number.'
    return { value: { q: q.text, a: `${x}${q.own.unit ? ` ${q.own.unit}` : ''}`, n: x }, facts: null }
  }
  const text = (v.text ?? '').replace(/\s+/g, ' ').trim()
  const kept = q.type === 'pct' || q.type === 'own' || q.type === 'amount' || q.type === 'usual'
  if (!text || text.length > (kept ? 500 : 160)) return 'Type a short answer, or choose "Not needed for this product".'
  if (kept) return { value: { q: q.text, a: text }, facts: null }
  // What a row is made of: the answer fills the row's blank material, and names the part when the words say one ("Cane").
  const part = q.type === 'what' ? guessPart({ element: '', material: text }) : null
  return { value: { q: q.text, a: text }, facts: { rows: [{ ...row!, material: text, ...(part ? { part } : {}) }] } }
}

export type CaneWorked = { lines: Line[]; sqft: number; rowBefore: number; rowAfter: number; before: number; after: number }
/** The case with this cane row worked by square feet at `rate` (today's Rates price), beside what it is now. Nothing is saved.
 *  Null when the row is no longer where the question found it, or no size was typed. */
export function caneWorked(d: Pick<CaseFull, 'lines' | 'width_in' | 'depth_in' | 'height_in'>, q: Ask, v: Typed, rate: number): CaneWorked | null {
  const i = (q.line?.position ?? 0) - 1
  const sqft = panelArea({ width: v.width_in ?? '', height: v.height_in ?? '', sqft: v.sqft ?? '' })
  if (!q.line || !d.lines[i] || low(d.lines[i].element) !== low(q.line.element) || sqft === null) return null
  const lines = d.lines.map(l => toLine(l))
  const size = { width: d.width_in === null ? null : Number(d.width_in), depth: d.depth_in === null ? null : Number(d.depth_in), height: d.height_in === null ? null : Number(d.height_in) }
  const both = num(v.width_in) && num(v.height_in)
  const calc = { ...newCalc('panel'), width: both ? String(num(v.width_in)) : '', height: both ? String(num(v.height_in)) : '', sqft: both ? '' : String(num(v.sqft)), rate: String(rate) } as Calc
  // The row follows the Rates entry "cane", as a cane row made on the case page does (ElementRow partPatch).
  const next = lines.map((l, j) => (j === i ? { ...l, kind: 'material' as const, part: 'cane' as const, quantity: '', unit: '', rate: '', amount: '', wood: '', calc, rate_key: 'cane' } : l))
  return { lines: next, sqft: Math.round(sqft * 100) / 100, rowBefore: Number(d.lines[i].amount), rowAfter: workCase(next, size)[i].amount, before: totals(lines, size).total, after: totals(next, size).total }
}

export const caneNote = (q: Ask, w: CaneWorked, rate: number) =>
  `Cane on "${q.line?.element.trim()}" is now priced by the square foot: ${w.sqft} sq ft × ${formatINR(rate)} = ${formatINR(w.rowAfter)} (it was ${formatINR(w.rowBefore)}). Price ${formatINR(w.before)} → ${formatINR(w.after)}.`

/** Saves the case with its cane row by square feet, submits it again when it was submitted, and writes why on the case.
 *  Saving always makes a case a draft, so a failed submit is said plainly (as reprice.ts does). */
export async function changeCane(s: Supabase, id: string, q: Ask, v: Typed, rate: number): Promise<CaneWorked> {
  const d = await fetchCase(s, id)
  const w = caneWorked(d, q, v, rate)
  if (!w) throw new TrainingError('invalid', 'This product has changed since the question was asked. Open it and check its cane row.')
  await saveCase(s, id, caseForm(d), w.lines)
  if (d.status === 'submitted') {
    try { await submitCase(s, id) } catch (e) {
      throw new TrainingError('invalid', `Saved with the cane by square feet but not submitted, so the estimator ignores it until it is: open the product and submit it. (${(e as TrainingError)?.message ?? 'no reason given'})`)
    }
  }
  await sendMessage(s, id, caneNote(q, w, rate)).catch(() => null)
  return w
}

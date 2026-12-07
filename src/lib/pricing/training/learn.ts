// Pricing > Training learns what is usual (owner, 7 Dec 2026, step B part 2: "it should study each shared pricing ... and ask
// the right set of questions"). From the submitted products whose kind a person chose, it counts what most products of one
// kind have (a chair usually has a wood finish row) and which rows usually name their material, and PROPOSES a question. An
// admin approves or declines each one on the Questions page; nothing is asked before that. It also works out the usual amount
// of a row, for the standing question "Is this amount right?". Counting only: no AI, no network, no React.

import { PARTS, PART_LABEL, PRODUCT_KINDS, guessPart, isPart, productKind, type ReviewCase, type ReviewLine } from './parts'

/** What a row is counted under: its named part, or the kinds every product is expected to have a row for. */
export const GROUPS = [...PARTS, 'structure', 'metal', 'overhead', 'margin'] as const
export type Group = (typeof GROUPS)[number]
export const GROUP_LABEL: Record<Group, string> = { ...PART_LABEL, structure: 'Wooden structure', metal: 'Metal frame', overhead: 'Overhead', margin: 'Margin' }
export const isGroup = (v: unknown): v is Group => (GROUPS as readonly unknown[]).includes(v)

/** A metal frame, by its kind or its words. */
export const isFrame = (l: ReviewLine): boolean => l.kind === 'metal' || /metal frame|ms frame|iron frame|metal structure/.test(`${l.element} ${l.material ?? ''}`.toLowerCase())

/** The group a row is in. `guess`: a row nobody has named counts by its words; used when asking, never when learning. */
export function groupOf(l: ReviewLine, guess = false): Group | null {
  if (isPart(l.part)) return l.part
  if (l.kind === 'structure' || l.kind === 'metal' || l.kind === 'overhead' || l.kind === 'margin') return l.kind
  return guess && !l.part ? guessPart(l) : null
}

/** A proposal needs this many submitted products of the kind, and this share of them agreeing. */
export const LEARN_MIN = 4
export const LEARN_SHARE = 2 / 3
/** The usual amount of a row needs this many rows, and a row is asked about when it is this many times above or below it. */
export const AMOUNT_MIN = 5
export const AMOUNT_FAR = 3

/** What Training learns from: submitted products whose kind a person chose. "Other" is not a kind to learn about. */
const taught = (cases: readonly ReviewCase[]) => cases.filter(c => c.status === 'submitted' && productKind(c.family) !== '' && c.family !== 'other')
const kindWords = (family: string) => `${(PRODUCT_KINDS.find(k => k.type === family)?.label ?? family).toLowerCase()} product`

/** A question Training proposes. `key` is what the admin's decision is kept under, so a decided proposal is never made again. */
export type Proposal = { key: string; rule: 'part' | 'material'; family: string; part: Group; ask: string; evidence: string }

/** What to propose, kind by kind, leaving out what the admin has already approved or declined. */
export function proposals(cases: readonly ReviewCase[], decided: readonly { key: string }[] = []): Proposal[] {
  const done = new Set(decided.map(d => d.key))
  const byKind = new Map<string, ReviewCase[]>()
  for (const c of taught(cases)) byKind.set(c.family, [...(byKind.get(c.family) ?? []), c])
  const out: Proposal[] = []
  for (const [family, list] of byKind) {
    if (list.length < LEARN_MIN) continue
    const words = kindWords(family)
    for (const part of GROUPS) {
      const have = list.filter(c => c.lines.some(l => groupOf(l) === part)).length
      if (have / list.length >= LEARN_SHARE) {
        out.push({ key: `part_${family}_${part}`, rule: 'part', family, part, ask: `Ask where "${GROUP_LABEL[part]}" is when a ${words} has no row for it`, evidence: `${have} of ${list.length} submitted ${words}s have one.` })
      }
      if (!isPart(part)) continue
      const rows = list.flatMap(c => c.lines.filter(l => groupOf(l) === part))
      const named = rows.filter(l => (l.material ?? '').trim()).length
      if (rows.length >= LEARN_MIN && named / rows.length >= LEARN_SHARE) {
        out.push({ key: `material_${family}_${part}`, rule: 'material', family, part, ask: `Ask what "${GROUP_LABEL[part]}" is made of when a ${words} leaves it blank`, evidence: `${named} of ${rows.length} "${GROUP_LABEL[part]}" rows on ${words}s name it.` })
      }
    }
  }
  return out.filter(p => !done.has(p.key))
}

/** The usual (middle) amount of a row, by `${kind}|${group}`. Overhead and margin are left out: they follow the price. */
export function usualAmounts(cases: readonly ReviewCase[]): Record<string, number> {
  const by = new Map<string, number[]>()
  for (const c of taught(cases)) for (const l of c.lines) {
    const g = groupOf(l), a = Number(l.amount)
    if (g && g !== 'overhead' && g !== 'margin' && a > 0) by.set(`${c.family}|${g}`, [...(by.get(`${c.family}|${g}`) ?? []), a])
  }
  const out: Record<string, number> = {}
  for (const [k, list] of by) {
    if (list.length < AMOUNT_MIN) continue
    const s = [...list].sort((a, b) => a - b), mid = s.length >> 1
    out[k] = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
  }
  return out
}

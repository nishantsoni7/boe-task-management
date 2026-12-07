// Pricing > Training: the same product taught twice, and related products (owner, 6 and 7 Dec 2026, piece 3 part 1).
// Owner's rules: a look-alike that differs (another size, another make) is only MARKED related, never merged; merging is only
// for the same product taught twice (part 2: TaughtTwice.tsx, 20270921000000). This file only decides what to show: counting and comparing, no AI,
// no network, no React. Nothing here changes a product or a price.

import { GROUP_LABEL, groupOf, isFrame, type Group } from './learn'
import { guessKind, productKind, type ReviewCase } from './parts'

/** What a product is made of. Finishes, overhead and margin are on nearly every product, so they tell nothing apart. */
const MAKE: readonly Group[] = ['structure', 'metal', 'cane', 'upholstery', 'cushion']
const DIMS = ['width_in', 'depth_in', 'height_in'] as const
/** What is compared: a saved product, or one being typed that has no rows yet. */
export type Named = { name: string; family: string; width_in?: number | null; depth_in?: number | null; height_in?: number | null }

/** The kind a person chose, or what the name says until someone does (as the product page shows it). */
const kind = (c: Named): string => productKind(c.family) || guessKind(c.name)
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
/** A product code inside a name: "100-AB002", "T-1". */
const CODE = /[a-z0-9]+-[a-z]*[0-9]+/i
export const codeOf = (name: string): string => (name.match(CODE)?.[0] ?? '').toUpperCase()
/** The name without its code: "100-AB008 Booth Sofa" and "100-AB007 Booth Sofa" are both "booth sofa". */
const bare = (name: string) => plain(name.replace(CODE, ' '))
/** Two sizes that cannot be the same piece: a dimension both have, more than an inch apart. */
const sizeClash = (a: Named, b: Named) => DIMS.some(d => a[d] != null && b[d] != null && Math.abs(Number(a[d]) - Number(b[d])) > 1)

export function makeUp(c: Pick<ReviewCase, 'lines'>): Group[] {
  return MAKE.filter(g => c.lines.some(l => groupOf(l, true) === g || (g === 'metal' && isFrame(l))))
}

/** The same product taught twice: the same product code, or exactly the same name, and no size that says otherwise.
 *  A one-word name ("Chair") or a short code ("C-1", reused on every quotation) is not enough by itself. */
export function sameProduct(a: Named, b: Named): boolean {
  const ka = kind(a), kb = kind(b)
  if ((ka && kb && ka !== kb) || sizeClash(a, b)) return false
  const code = codeOf(a.name)
  if (code.length >= 6 && code === codeOf(b.name)) return true
  const name = plain(a.name)
  return name.includes(' ') && name === plain(b.name)
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
/** The pairs an admin called "Not the same" (final), as a lookup. */
export const decidedPairs = (pairs: readonly (readonly [string, string])[]): ReadonlySet<string> => new Set(pairs.map(([a, b]) => pairKey(a, b)))
const same = (a: Named & { id?: string }, b: ReviewCase, notSame?: ReadonlySet<string>) => sameProduct(a, b) && !(a.id && notSame?.has(pairKey(a.id, b.id)))

export const sameAs = (me: Named & { id?: string }, cases: readonly ReviewCase[], notSame?: ReadonlySet<string>): ReviewCase[] => cases.filter(c => c.id !== me.id && same(me, c, notSame))
/** Every two products that look like one taught twice, lowest number first, less the pairs already called "Not the same". */
export function samePairs(cases: readonly ReviewCase[], notSame?: ReadonlySet<string>): [ReviewCase, ReviewCase][] {
  const by = [...cases].sort((a, b) => a.case_no - b.case_no)
  return by.flatMap((a, i) => by.slice(i + 1).filter(b => same(a, b, notSame)).map((b): [ReviewCase, ReviewCase] => [a, b]))
}

/** The price a product was taught at: its rows added up. */
export const taughtTotal = (c: Pick<ReviewCase, 'lines'>): number => c.lines.reduce((n, l) => n + Number(l.amount), 0)
export const sizeText = (c: Named): string => { const s = DIMS.flatMap(d => (c[d] != null ? [Number(c[d])] : [])); return s.length ? `${s.join(' × ')} in` : '' }

export type RelatedTo = { c: ReviewCase; why: string }
/** Products of the same kind that are made of the same parts, or carry the same name in another size. Never the same product. */
export function relatedTo(me: ReviewCase, cases: readonly ReviewCase[], notSame?: ReadonlySet<string>): RelatedTo[] {
  const k = kind(me), make = makeUp(me), name = bare(me.name)
  if (!k) return []
  return cases.flatMap((c): RelatedTo[] => {
    if (c.id === me.id || kind(c) !== k || same(me, c, notSame)) return []
    if (name.includes(' ') && bare(c.name) === name) return [{ c, why: 'Same name, another size or make' }]
    if (make.length && makeUp(c).join() === make.join()) return [{ c, why: `Same parts: ${make.map(g => GROUP_LABEL[g].toLowerCase()).join(', ')}` }]
    return []
  }).sort((a, b) => a.c.case_no - b.c.case_no)
}

// Pricing > Training: what a row IS (cane weaving, wood finish, metal finish, upholstery, seat cushion) apart from how it is added up (its kind), and
// what kind of product a case is (owner, 6 Dec 2026). In the first 21 cases cane was typed six ways ("Back weaving", "Cane",
// "Back panel"...) and finish three, and every case carried the same default kind, so nothing could tell a cane chair from a
// table. A part is a label: it never changes a price. Pure: no network, no React (20270917000000).

import { PRODUCT_TYPES, productType } from '@/lib/pricing/features'

// Upholstery and Seat cushion joined on 7 Dec 2026 (20270920000000): both are on about half the chairs taught so far.
export const PARTS = ['cane', 'wood_finish', 'metal_finish', 'upholstery', 'cushion'] as const
export type Part = (typeof PARTS)[number]
/** '' = nobody has said; 'none' = a person looked and it is none of the named parts. */
export type PartTag = Part | 'none' | ''
export const PART_LABEL: Record<Part, string> = { cane: 'Cane weaving', wood_finish: 'Wood finish', metal_finish: 'Metal finish', upholstery: 'Upholstery', cushion: 'Seat cushion' }
export const isPart = (v: unknown): v is Part => (PARTS as readonly unknown[]).includes(v)
export const partTag = (v: unknown): PartTag => (isPart(v) || v === 'none' ? v : '')
/** The Rates entry a part's row follows by itself when it is first chosen. Wood finish has two (Polish, chair and armchair), so the person picks. */
export const PART_RATE_KEY: Partial<Record<Part, string>> = { cane: 'cane', metal_finish: 'metal_finish', cushion: 'cushion' }

/** What a row looks like from its words. A suggestion for a person to confirm; never saved by itself on a taught case. */
export function guessPart(l: { element: string; material?: string | null; unit?: string | null }): Part | null {
  const words = `${l.element} ${l.material ?? ''}`.toLowerCase()
  if (/\bcane\b|rattan|wicker|weav/.test(words)) return 'cane'
  // "Back panel, 2.25 sq ft": a back priced by area is the cane panel in every case taught so far.
  if (/\bback\b/.test(words) && /sq\.?\s*ft/.test((l.unit ?? '').toLowerCase())) return 'cane'
  if (/powder|plating|plated|\bpvd\b|metal (finish|polish|coat)/.test(words)) return 'metal_finish'
  if (/cushion|\bfoam\b/.test(words)) return 'cushion'
  if (/upholst|fabric|leather|rexine/.test(words)) return 'upholstery'
  if (/polish|lacquer|melamine|\bstain|\bfinish/.test(words)) return 'wood_finish'
  return null
}

/** The kinds of product a case can be: the product types the rest of Pricing already uses, by name, then Other. */
export const PRODUCT_KINDS: { type: string; label: string }[] = [...PRODUCT_TYPES.map(t => ({ type: t.type, label: t.label })).sort((a, b) => a.label.localeCompare(b.label)), { type: 'other', label: 'Other' }]
/** A saved kind as the form holds it: '' (not chosen) for anything that is not a product type. Every case taught before
 *  6 Dec 2026 carries the column's first default, which says nothing about the product. */
export const productKind = (family: unknown): string => (typeof family === 'string' && PRODUCT_KINDS.some(k => k.type === family) ? family : '')
/** The kind a name suggests ("Dining chair, cane back" is a chair), or '' when the name does not say. */
export const guessKind = (name: string): string => productType(name) ?? ''

export type ReviewLine = { position: number; element: string; material: string | null; quantity: number | null; unit: string | null; rate: number | null; amount: number; part: string | null
  /** 20270918000000, for the questions (ask.ts); absent until that migration is applied. */
  kind?: string; calc_type?: string | null; pct?: string | null }
export type ReviewCase = { id: string; case_no: number; name: string; status: string; family: string; image_path: string | null; lines: ReviewLine[]
  /** 20270918000000; absent until that migration is applied. */
  width_in?: number | null; depth_in?: number | null; height_in?: number | null; answers?: Record<string, unknown> }
/** One case that still needs a person: its kind is not chosen, or a row looks like a named part and nobody has said. */
export type ToCheck = { c: ReviewCase; needsKind: boolean; kindGuess: string; rows: { line: ReviewLine; guess: Part }[] }

/** The cases to check, in case order. A row with a part (or "none of these") is never asked again. */
export function toCheck(cases: readonly ReviewCase[]): ToCheck[] {
  return cases.flatMap((c): ToCheck[] => {
    const needsKind = productKind(c.family) === ''
    const rows = c.lines.flatMap(line => { const guess = line.part ? null : guessPart(line); return guess ? [{ line, guess }] : [] })
    return needsKind || rows.length ? [{ c, needsKind, kindGuess: needsKind ? guessKind(c.name) : '', rows }] : []
  })
}

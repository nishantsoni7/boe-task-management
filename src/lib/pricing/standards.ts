// Pricing > Standards: the sizes BOE treats as standard (owner, 28 Nov 2026; 20270829000100): dining, lounge and high chairs, beds,
// sofas, booth sofa by seating capacity, seat heights and the height of a dining table, all in inches. A quotation line and a
// Training case can take a size from here when a person asks for it; nothing fills by itself and a change never alters a line
// that already has its size. The estimator is not changed: a line that has a size simply has one it can read.
// Pure: no network, no React.

import type { DimensionUnit } from '@/lib/quotations/math'

export type StandardGroup = 'chairs' | 'beds' | 'sofas' | 'booth' | 'heights'
export type Standard = { key: string; grp: StandardGroup; name: string; detail: string; seeded: boolean; a: number | null; b: number | null; c: number | null; updated_at: string; updated_by_name: string | null }
export type StandardChange = { id: number; key: string; name: string; a: number | null; b: number | null; c: number | null; set_at: string; set_by_name: string | null }

export const GROUPS: readonly StandardGroup[] = ['chairs', 'beds', 'sofas', 'booth', 'heights']
export const GROUP_TITLE: Record<StandardGroup, string> = { chairs: 'Chairs', beds: 'Beds', sofas: 'Sofas', booth: 'Booth sofa, by seating capacity', heights: 'Heights' }
export const GROUP_SUB: Record<StandardGroup, string> = {
  chairs: 'Width, depth and overall height. The seat height is read from Heights below, so it is kept in one place.',
  beds: 'The size of the finished bed.',
  sofas: 'Overall size of the sofa.',
  booth: 'One depth and height for every booth, and a length for each seating capacity.',
  heights: 'One number each. The chairs above use these as their seat height.',
}

/** What the three sizes of a standard are called, in order (a, b, c). Fewer than three when it has fewer. */
export function columns(s: Pick<Standard, 'key' | 'grp'>): string[] {
  switch (s.grp) {
    case 'chairs': return ['Width', 'Depth', 'Height']
    case 'beds': return ['Width', 'Length', 'Headboard height']
    case 'sofas': return ['Length', 'Depth', 'Height']
    case 'heights': return ['Height']
    case 'booth': return s.key === 'booth_all' ? ['Depth', 'Height'] : ['Length']
  }
}
/** The sizes of a standard, one per column. */
export const sizesOf = (s: Pick<Standard, 'key' | 'grp' | 'a' | 'b' | 'c'>): (number | null)[] => [s.a, s.b, s.c].slice(0, columns(s).length)
/** Every size of the standard is entered. */
export const isFilled = (s: Pick<Standard, 'key' | 'grp' | 'a' | 'b' | 'c'>): boolean => sizesOf(s).every(v => v !== null && v > 0)

/** The Heights row a chair reads its seat height from. */
export function seatKey(s: Pick<Standard, 'key' | 'grp'>): string | null {
  if (s.grp !== 'chairs') return null
  return s.key.startsWith('high') ? 'sh_high' : s.key === 'lounge' ? 'sh_lounge' : 'sh_chair'
}
export const seatHeight = (s: Pick<Standard, 'key' | 'grp'>, all: readonly Standard[]): number | null => {
  const k = seatKey(s)
  return k ? all.find(x => x.key === k)?.a ?? null : null
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d
/** "20" and "22.5": inches as written, never trailing zeros. */
export const inches = (n: number): string => String(round(n, 2))
/** The sizes as a person reads them: "20 × 21 × 33". */
export const sizeLine = (sizes: readonly number[]): string => sizes.map(inches).join(' × ')

/** A standard a person can choose on a quotation line or a Training case: a name, and width, depth and height in inches. */
export type SizePick = { key: string; label: string; size: [number, number, number] }

/**
 * The standards with three sizes that are all entered, ready to choose: chairs, beds, sofas, and each booth capacity combined with the
 * depth and height every booth has ("Booth sofa, 6 seats": its length, then the depth and height). Width, depth, height, in that order:
 * a sofa's or booth's length is its width; a bed's length is its depth and its headboard height its height.
 */
export function pickList(rows: readonly Standard[]): SizePick[] {
  const label = (s: Standard) => (s.detail ? `${s.name}, ${s.detail}` : s.name)
  const picks: SizePick[] = []
  for (const s of rows) {
    if (s.grp === 'chairs' || s.grp === 'beds' || s.grp === 'sofas') {
      if (isFilled(s)) picks.push({ key: s.key, label: label(s), size: [s.a!, s.b!, s.c!] })
    }
  }
  const all = rows.find(s => s.key === 'booth_all')
  if (all && isFilled(all)) {
    for (const s of rows) if (s.grp === 'booth' && s.key !== 'booth_all' && isFilled(s)) picks.push({ key: s.key, label: `Booth sofa, ${s.name}`, size: [s.a!, all.a!, all.b!] })
  }
  return picks
}

/**
 * The size as a quotation line writes it, in the quotation's unit: inches as they are, centimetres to one decimal and marked cm. The estimator
 * reads a line's size without the quotation's unit, so a bare 50.8 would be read as inches; "cm" makes it read right.
 */
export function sizeText(size: readonly number[], unit: DimensionUnit): string {
  return unit === 'cm' ? sizeLine(size.map(n => round(n * 2.54, 1))) + ' cm' : sizeLine(size)
}

/** Width, depth and height for a Training case, in inches, as the text boxes hold them. */
export const trainingSize = (size: readonly number[]): { width_in: string; depth_in: string; height_in: string } =>
  ({ width_in: inches(size[0]), depth_in: inches(size[1]), height_in: inches(size[2]) })

// Resize table (owner, 28 Dec 2026): a client's small single-pedestal table is wanted much longer. The line's size decides
// the base: up to 36 in one pedestal, above 36 and up to 42 the person chooses, above 42 always two, and two are always
// joined at the bottom. The words go into Change it's box, where they can be read and edited before paying.

import { guideSvg, pieceCamera, type Box } from '@/lib/hotelCatalog/sizeGuide'
import { sizeToInches, type DimensionUnit } from './math'

export type TableSize = { length: number; width: number; height: number | null; bases: readonly (1 | 2)[] }

/** The table's size in inches and the base counts allowed for it; null when this is not a table with a length and a width. */
export function tableSize(name: string, sizeText: string, unit: DimensionUnit): TableSize | null {
  // shortcut: round tops are left alone (they keep one pedestal); add a rule when a large round one needs two.
  if (!/\btables?\b/i.test(name) || /\b(dia|diameter)\b|ø/i.test(sizeText)) return null
  const converted = sizeToInches(sizeText)
  const parts = (converted ?? sizeText.replace(/\([^)]*\)/g, ' ').replace(/["”]|\bin(ch(es)?)?\b|\bcm\b/gi, ''))
    .split(/[x×*]/i).map(p => Number(p.trim()))
  if (parts.length < 2 || parts.length > 3 || parts.some(n => !(n > 0))) return null
  // sizeToInches has already converted a size that names its own unit; a bare number on a cm quotation has not been.
  const k = !converted && (/\bcm\b/i.test(sizeText) || (unit === 'cm' && !/["”]|\bin/i.test(sizeText))) ? 1 / 2.54 : 1
  const [a, b, h] = parts.map(n => Math.round(n * k * 2) / 2)
  const length = Math.max(a, b), width = Math.min(a, b)
  if (length === width && /\bround\b/i.test(name)) return null
  return { length, width, height: h ?? null, bases: length <= 36 ? [1] : length <= 42 ? [1, 2] : [2] }
}

export function tableInstruction(t: TableSize, bases: 1 | 2): string {
  const size = `Resize the table to ${t.length} in long x ${t.width} in wide${t.height ? `, ${t.height} in high` : ''}, with a ${t.length === t.width ? 'square' : 'rectangular'} top.`
  if (bases === 1) return `${size} Keep one central pedestal, in proportion to the new top. If it has four legs, keep four legs.`
  // The owner found thicker columns far too heavy (28 Dec): each column copies the original's, a little thicker only on a deep top.
  // Always two, never four, unless the person types it (owner, 28 Dec).
  // Without the share, a 42 x 30 top came back as a narrow plank over heavy columns (owner, 28 Dec).
  const depth = `The top is deep: its depth is ${Math.round(t.width / t.length * 100)}% of its length.`
  return `${size} ${depth} If it has one central pedestal, replace it with only TWO copies of that column, one near each end, same shape, ${t.width > 36 ? 'a little thicker' : 'no wider'}. Join them into ONE base by a low floor piece. Camera faces the long edge, never the end.`
}

/** The sentence that goes with the grey model below. */
export const TABLE_GUIDE_PROMPT = 'IMAGE 2 is a plain grey model of the wanted table. Take from it the camera angle, the shape of the top and where the two columns stand, not the camera of IMAGE 1. Exactly two columns in the whole picture, never four. Take the design, column shape, colour and material from IMAGE 1 only, and never show grey blocks.'

/**
 * IMAGE 2 of a two-base resize: words alone kept photographing a 60 in table from its end (owner, 28 Dec 2026), so the
 * camera and the proportions are shown, as Clean up does. Read from the instruction; null for any other change.
 */
export function tableGuideSvg(instruction: string): string | null {
  const m = /Resize the table to ([\d.]+) in long x ([\d.]+) in wide(?:, ([\d.]+) in high)?/.exec(instruction)
  if (!m || !/\bTWO\b/.test(instruction)) return null
  const l = Number(m[1]), w = Number(m[2]), h = Number(m[3] ?? 30), c = Math.min(w / 4, w > 36 ? 8.5 : 7)
  const column = (at: number): Box => [l * at - c / 2, w / 2 - c / 2, 2, c, c, h - 4, true]
  const boxes: Box[] = [[l * 0.1, w / 2 - c * 0.7, 0, l * 0.8, c * 1.4, 2], column(0.18), column(0.82), [0, 0, h - 2, l, w, 2]]
  return guideSvg(boxes, { ...pieceCamera(boxes), yaw: 25, pitch: 16 })
}

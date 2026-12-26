// Undo and redo for products deleted on the quotation page (owner, 26 Dec 2026: products deleted by mistake could not be brought back).
// Each step puts back or takes away ONE product and leaves the rest of the page alone, so work typed after a delete is never rolled back.
// shortcut: the steps live only while the page is open, keep them with the local draft if people lose products over a refresh.

import type { QuoteArea, QuoteLine } from './math'

/** A deleted product and where it was. The area is kept by name and place too: a Save gives every area a new key. */
export type RemovedLine = { line: QuoteLine; index: number; area: { name: string; index: number } | null }
export type RemovedSteps = { undo: RemovedLine[]; redo: RemovedLine[] }
export const NO_STEPS: RemovedSteps = { undo: [], redo: [] }

type Result = { lines: QuoteLine[]; steps: RemovedSteps; line: QuoteLine }

function take(lines: QuoteLine[], areas: QuoteArea[], key: string): RemovedLine | null {
  const index = lines.findIndex(l => l.key === key)
  if (index < 0) return null
  const at = areas.findIndex(a => a.key === lines[index].area_key)
  return { line: lines[index], index, area: at < 0 ? null : { name: areas[at].name, index: at } }
}

/** Deletes a product. A new delete ends the redo steps, as in any editor. */
export function removeLine(lines: QuoteLine[], areas: QuoteArea[], steps: RemovedSteps, key: string): Result | null {
  const r = take(lines, areas, key)
  return r && { lines: lines.filter(l => l.key !== key), steps: { undo: [...steps.undo, r], redo: [] }, line: r.line }
}

/** Brings back the last deleted product, whole and in its place. Its area is gone: outside any area. */
export function undoRemove(lines: QuoteLine[], areas: QuoteArea[], steps: RemovedSteps): Result | null {
  const r = steps.undo.at(-1)
  if (!r) return null
  const was = r.area
  const area = areas.find(a => a.key === r.line.area_key)
    ?? (was && (areas[was.index]?.name === was.name ? areas[was.index] : areas.find(a => a.name === was.name)))
  const line = { ...r.line, area_key: area?.key ?? null }
  return { lines: [...lines.slice(0, r.index), line, ...lines.slice(r.index)], steps: { undo: steps.undo.slice(0, -1), redo: [...steps.redo, { ...r, line }] }, line }
}

/** The product the next redo deletes. None once a Save has given it a new key: redo never guesses which product to delete. */
export const nextRedo = (lines: QuoteLine[], steps: RemovedSteps): QuoteLine | null => {
  const key = steps.redo.at(-1)?.line.key
  return lines.find(l => l.key === key) ?? null
}

/** Deletes again the product the last undo brought back, as it is now. */
export function redoRemove(lines: QuoteLine[], areas: QuoteArea[], steps: RemovedSteps): Result | null {
  const next = nextRedo(lines, steps)
  const r = next && take(lines, areas, next.key)
  return r && { lines: lines.filter(l => l !== r.line), steps: { undo: [...steps.undo, r], redo: steps.redo.slice(0, -1) }, line: r.line }
}

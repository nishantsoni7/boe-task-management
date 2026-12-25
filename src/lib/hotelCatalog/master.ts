// Hotel Catalog: what a published collection says in the client's catalogue, and the order of the master catalogue.
// Client-safe and pure: the screens, the routes and the PDF share it.
//
// THE MASTER CATALOGUE IS ONE ORDERED LIST (owner, 24 Dec 2026: "one master catalog of all", with new intro and end
// pages and extra pages in the middle): each row is a published collection or a page the team uploaded. A page above the
// collections is an intro page, one between them a middle page, one below them an end page. Nothing else marks it.

import { BED_PIECE, MAX_NAME, UUID, type Edition } from './catalog'
import { pieceOf, piecesFor } from './pieces'
import type { Sizes } from './sizes'

export const MAX_FINISH_NAME = 40
export const MAX_CODE = 30
export const MAX_PAGE_LABEL = 80
export const MAX_EXTRA_PAGES = 60
export const PAGE_FOLDER = 'master'
export const PDF_FOLDER = 'books'
export const extraPagePath = (id: string) => `${PAGE_FOLDER}/${id}.jpg`

/** The close-up window: 570 x 220 pixels of an 1800 x 1344 picture, as fractions (the approved design's window). */
export const CROP_W = 570 / 1800
export const CROP_H = 220 / 1344

/** A finish as the client reads it, with the part of a locked picture that shows it (top left corner, fractions). */
export type Finish = { name: string; piece: string | null; x: number; y: number }
/** `codes`: BOE's own product code of a piece, typed by the team, by piece key. A piece without one is not in it. */
export type CatalogueSheet = { title: string; wood: Finish; fabric: Finish; codes?: Record<string, string> }

export const EDITION_LINE: Record<Edition, string> = { resort: 'Resort edition', business: 'Business hotel edition' }

/** What the form starts with: the approved close-ups' places. The names stay empty: nobody has said them yet. */
export function startingSheet(name: string, edition: Edition, locked: ReadonlySet<string>): CatalogueSheet {
  const first = (keys: string[]) => keys.find(k => locked.has(k)) ?? null
  return {
    title: name,
    wood: { name: '', piece: first(edition === 'business' ? ['entrance_wall', 'desk_tv_wall', 'bedside_wall'] : ['wardrobe', 'tv_unit', 'bedside']), x: 665 / 1800, y: 185 / 1344 },
    fabric: { name: '', piece: first([BED_PIECE]), x: 423 / 1800, y: 220 / 1344 },
  }
}

const oneLine = (v: unknown) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''

/** The sheet as it may be stored, or the first thing wrong with it in plain words. */
export function cleanSheet(raw: unknown, edition: Edition): CatalogueSheet | string {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title = oneLine(given.title)
  if (!title) return 'Give the collection the name a client will read.'
  if (title.length > MAX_NAME) return `Keep the name under ${MAX_NAME} characters.`
  const finishes: Finish[] = []
  for (const [key, label] of [['wood', 'wood finish'], ['fabric', 'fabric']] as const) {
    const f = (given[key] && typeof given[key] === 'object' ? given[key] : {}) as Record<string, unknown>
    const name = oneLine(f.name)
    if (name.length > MAX_FINISH_NAME) return `Keep the ${label} under ${MAX_FINISH_NAME} characters.`
    if (f.piece !== null && !piecesFor(edition).some(p => p.key === f.piece)) return `Choose the picture that shows the ${label}.`
    const inside = (v: unknown, size: number) => Math.min(Math.max(typeof v === 'number' && Number.isFinite(v) ? v : 0, 0), 1 - size)
    finishes.push({ name, piece: f.piece as string | null, x: inside(f.x, CROP_W), y: inside(f.y, CROP_H) })
  }
  const typed = (given.codes && typeof given.codes === 'object' ? given.codes : {}) as Record<string, unknown>
  const codes: Record<string, string> = {}
  const usedBy = new Map<string, string>()
  for (const p of piecesFor(edition)) {
    const code = oneLine(typed[p.key])
    if (!code) continue
    if (code.length > MAX_CODE) return `Keep the code of the ${p.label} under ${MAX_CODE + 1} characters.`
    const other = usedBy.get(code.toUpperCase())
    if (other) return `The code ${code} is on two pieces: ${other} and ${p.label}. Give each piece its own code.`
    usedBy.set(code.toUpperCase(), p.label)
    codes[p.key] = code
  }
  return { title, wood: finishes[0], fabric: finishes[1], codes }
}

export type MasterEntry = { type: 'collection'; id: string } | { type: 'page'; id: string; label: string }

/** The saved list, or the browser's, with anything that is not a row dropped, and no row twice. */
export function cleanEntries(raw: unknown): MasterEntry[] {
  const seen = new Set<string>()
  return (Array.isArray(raw) ? raw : []).flatMap((e): MasterEntry[] => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !UUID.test(e.id) || seen.has(e.id)) return []
    seen.add(e.id)
    if (e.type === 'collection') return [{ type: 'collection', id: e.id }]
    if (e.type === 'page') return [{ type: 'page', id: e.id, label: oneLine(e.label).slice(0, MAX_PAGE_LABEL) || 'Page' }]
    return []
  })
}

/** The list with today's published collections: one no longer published is left out, a new one goes after the last collection. */
export function withPublished(entries: readonly MasterEntry[], published: readonly string[]): MasterEntry[] {
  const kept = entries.filter(e => e.type === 'page' || published.includes(e.id))
  const fresh = published.filter(id => !entries.some(e => e.id === id)).map(id => ({ type: 'collection' as const, id }))
  const last = kept.findLastIndex(e => e.type === 'collection')
  const at = last >= 0 ? last + 1 : kept.length
  return [...kept.slice(0, at), ...fresh, ...kept.slice(at)]
}

/** One row of the Master catalogue screen. */
export type MasterRow = MasterEntry & {
  title: string
  pictureUrl: string | null
  edition?: Edition
  pieces?: number
  /** Published, but its king bed is unlocked: it waits, unticked. */
  waiting?: boolean
}

export type Quality = 'share' | 'standard' | 'high'
/** Pixels on the long side of the large pictures (rooms, beds, wardrobe) and the small ones, and the JPEG quality. */
export const QUALITIES: Record<Quality, { label: string; hint: string; large: number; small: number; jpeg: number }> = {
  share: { label: 'Small file', hint: 'For WhatsApp and email', large: 1200, small: 700, jpeg: 74 },
  standard: { label: 'Standard', hint: 'For reading on a screen and office printing', large: 1800, small: 1000, jpeg: 82 },
  high: { label: 'High resolution', hint: 'For a printing press; a large file', large: 3000, small: 1800, jpeg: 90 },
}

const fileSafe = (title: string) => title.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim()
/** "BOE Wingback Channel - Resort edition - 2026-12-24 1830.pdf": the date and time (India) are the version. */
export function bookFileName(title: string, now: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map(x => [x.type, x.value]))
  return `BOE ${fileSafe(title) || 'Hotel catalogue'} - ${p.year}-${p.month}-${p.day} ${p.hour}${p.minute}.pdf`
}

/** A piece's size as the catalogue prints it. A bed gives its mattress, never the frame. */
export function catalogueSize(key: string, sizes: Sizes): string {
  const z = sizes[key]
  if (!z || !pieceOf(key)) return ''
  if (key === BED_PIECE) return `Mattress: ${z.w} × ${z.l} in`
  if (key === 'bed_twin') return `Mattresses: ${z.w} × ${z.l} in each`
  if (z.dia !== undefined) return `${z.dia} (diameter) × ${z.h} in`
  return `${z.w} × ${z.d} × ${z.h} in`
}

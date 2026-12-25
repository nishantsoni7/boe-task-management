// Hotel Catalog: what a collection says in the client's catalogue, and the order of a catalogue's pages.
// Client-safe and pure: the screens, the routes and the PDF share it.
//
// THREE PARTS (owner, 24 and 25 Dec 2026): intro pages, the collections with pages of the team's own among them, end pages.
// Only the team's pages are saved. Which collections go in, and the order, are chosen each time and live in the address.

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

/** Where a page of the team's own stands: before the contents, among the collections, or after them. */
export type Place = 'intro' | 'middle' | 'end'
/** `after`: the collection a middle page was put behind; it stands there again when that collection is chosen. */
export type SavedPage = { id: string; label: string; place: Place; after: string | null }

/** The saved pages, or the browser's, with anything that is not a page dropped, and no page twice. */
export function cleanPages(raw: unknown): SavedPage[] {
  const seen = new Set<string>()
  return (Array.isArray(raw) ? raw : []).flatMap((e): SavedPage[] => {
    if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !UUID.test(e.id) || seen.has(e.id)) return []
    seen.add(e.id)
    const place: Place = e.place === 'intro' || e.place === 'end' ? e.place : 'middle'
    const after = place === 'middle' && typeof e.after === 'string' && UUID.test(e.after) ? e.after : null
    return [{ id: e.id, label: oneLine(e.label).slice(0, MAX_PAGE_LABEL) || 'Page', place, after }]
  })
}

/**
 * The catalogue's three parts, in order. `ids` are the chosen collections and pages in the order wanted. A saved page not in
 * `ids` is put where it belongs: intro and end pages last in their part, a middle page behind its collection.
 */
export function arrange(pages: readonly SavedPage[], ids: readonly string[]): Record<Place, string[]> {
  const byId = new Map(pages.map(p => [p.id, p]))
  const part = (place: Place) => [
    ...ids.filter(id => byId.get(id)?.place === place),
    ...pages.filter(p => p.place === place && !ids.includes(p.id)).map(p => p.id),
  ]
  const middle = ids.filter(id => (byId.get(id)?.place ?? 'middle') === 'middle')
  for (const p of pages) {
    if (p.place !== 'middle' || middle.includes(p.id)) continue
    let at = p.after ? middle.indexOf(p.after) + 1 : 0
    if (at === 0) at = middle.length
    else while (at < middle.length && byId.has(middle[at])) at++
    middle.splice(at, 0, p.id)
  }
  return { intro: part('intro'), middle, end: part('end') }
}

/** Rows in one column of the contents page; it has two. */
export const CONTENTS_ROWS = 11
/** `linked`: a page of BOE's own has words that open the contents page. */
export const contentsPagesFor = (collections: number, linked = false) => collections > 1 || (linked && collections > 0) ? Math.ceil(collections / (2 * CONTENTS_ROWS)) : 0

/** What the Create catalogue screen knows about a collection that can go in: its king bed is locked. */
export type MasterCollection = {
  id: string
  /** What the client reads: the typed name, or the collection's own while nobody has typed one. */
  title: string
  detailed: boolean
  edition: Edition
  pictureUrl: string | null
  pieces: number
  /** Pieces without a locked picture: left out of the PDF. */
  pending: string[]
  /** Pages it takes. */
  sheets: number
}
export type MasterPage = SavedPage & { pictureUrl: string | null }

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

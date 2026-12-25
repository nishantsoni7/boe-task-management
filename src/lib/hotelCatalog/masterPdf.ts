// Hotel Catalog: the client's catalogue, in the owner's approved three-page design (24 Dec 2026). SERVER ONLY.
//
// Each collection has an overview, "Sleep & living" and "Work & storage"; pieces that do not fit go on one more page in
// the same style. One collection or all of them, with the team's own pages anywhere between.
//
// EVERY NUMBER HERE IS THE APPROVED ARTWORK (points, from the top left; a text's y is its BASELINE). Do not tidy them.
// The approved PDF was drawn with no kerning and no ligatures, so both are off (FEATURES): with them on, the words move.
// scripts/dev/compare-hotel-catalogue.mts redraws the approved sample and compares it with the approved file. The sample's
// product pictures are never in git (public repository), so that check runs on the owner's PC, not in CI.

import path from 'node:path'
import sharp from 'sharp'
import { linksToContents, type BoePageKey } from './boePages'
import { drawBoeFooter, drawBoePage, type BoeInk } from './boePagesPdf'
import { BED_PIECE } from './catalog'
import { CONTENTS_ROWS, contentsPagesFor, CROP_W } from './master'

// PDFKit is a CJS module. Next.js may wrap it so the constructor lands on .default.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocumentRaw = require('pdfkit')
const PDFDocument: typeof import('pdfkit') = PDFDocumentRaw.default ?? PDFDocumentRaw

const W = 841.889764, H = 595.275591, M = 32
const PAPER = '#F8F6F2', INK = '#252421', MUTED = '#665F57', HAIR = '#C8C0B5', ORANGE = '#B94A36'
const ASSETS = path.join(process.cwd(), 'assets', 'hotel-catalogue')
const FONTS = { Editorial: 'CormorantGaramond_400Regular.ttf', Sans: 'Inter_400Regular.ttf', SansBold: 'OpenSans-Semibold.ttf' }
type Font = keyof typeof FONTS
const FEATURES = { kern: false, liga: false, clig: false, calt: false, ccmp: false, locl: false, rlig: false, mark: false, mkmk: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[]
const EMAIL = 'info@bestofexports.com', PHONE = '+91 80030 34966', SITE = 'bestofexports.com'
/** 0.0001 pt down, unseen in print: many edges sit exactly on a pixel line, and without it rounding put them one pixel up. */
const NUDGE = 0.0001
const GAP = 14
const COL = (W - 2 * M - 3 * GAP) / 4
const PANEL = 2 * COL + GAP
/** Height over width of a piece picture and of a room picture, as the approved design draws them. */
const PIECE_SHAPE = 1344 / 1800, ROOM_SHAPE = 1208 / 1800

export type BookPiece = { key: string; name: string; size: string; /** BOE's product code, when there is one. */ code?: string }
export type BookFinish = { name: string; piece: string | null; x: number; y: number }
export type BookCollection = {
  kind: 'collection'
  title: string
  edition: string
  construction: string
  pieces: BookPiece[]
  /** Which room views there are. */
  rooms: { key: string; caption: string }[]
  finishes: BookFinish[]
  /** The pictures by piece or room key; read only when its pages are drawn, so all of them are never in memory together. */
  pictures: () => Promise<Map<string, Buffer>>
}
export type BookPage = { kind: 'page'; image: () => Promise<Buffer> }
/** One of BOE's own five pages, with the photos it shows. */
export type BookBoePage = { kind: 'boe'; page: BoePageKey; label: string; photos: () => Promise<Map<string, { bytes: Buffer; replaced: boolean }>> }
export type BookEntry = BookCollection | BookPage | BookBoePage

// ── Which piece goes where ───────────────────────────────────────────────────────────────────────────────────────

const SLEEP = [BED_PIECE, 'bed_twin', 'bedside', 'bedside_wall', 'lounge_chair', 'coffee_table', 'sofa', 'coffee_table_round', 'bench']
const WORK = ['wardrobe', 'entrance_wall', 'study_table', 'desk_tv_wall', 'tv_unit', 'study_chair', 'pantry_unit', 'luggage_rack']
const BEDS = [BED_PIECE, 'bed_twin'], ANCHORS = ['wardrobe', 'entrance_wall']
/** Wide pieces, which take a large panel first when a bed does not. */
const WIDE = ['study_table', 'desk_tv_wall', 'tv_unit', 'sofa', 'bench', 'coffee_table']
const LARGE_PICTURES = new Set([...BEDS, ...ANCHORS, 'room_hero', 'room_entrance'])
export const isLargePicture = (key: string) => LARGE_PICTURES.has(key)

export type Placed = BookPiece & { ref: string }
export type Sheet = { section: 'sleep' | 'work'; anchor: Placed | null; large: Placed[]; small: Placed[] }

/** The product pages of a collection: the approved two for the approved set, one more only when a page is full. */
export function planSheets(pieces: readonly BookPiece[]): Sheet[] {
  const sheets: Sheet[] = []
  for (const [section, order] of [['sleep', SLEEP], ['work', WORK]] as const) {
    // A piece this list does not know yet is never dropped: it goes at the end of Work & storage.
    const rank = (p: BookPiece) => order.indexOf(p.key)
    let left = pieces.filter(p => rank(p) >= 0).sort((a, b) => rank(a) - rank(b))
    if (section === 'work') left = [...left, ...pieces.filter(p => !SLEEP.includes(p.key) && !WORK.includes(p.key))]
    while (left.length) {
      const anchor = left.find(p => ANCHORS.includes(p.key)) ?? null
      const rest = left.filter(p => p !== anchor)
      const large = [...rest.filter(p => BEDS.includes(p.key)), ...rest.filter(p => WIDE.includes(p.key)), ...rest.filter(p => !BEDS.includes(p.key) && !WIDE.includes(p.key))].slice(0, 2)
      const others = rest.filter(p => !large.includes(p))
      let room = anchor ? 3 : 4
      if (others.length === room + 1) room-- // never one piece alone on a page
      const small = others.slice(0, room)
      const place = (p: BookPiece): Placed => ({ ...p, ref: '' })
      sheets.push({ section, anchor: anchor && place(anchor), large: large.map(place), small: small.map(place) })
      left = others.slice(room)
    }
  }
  sheets.flatMap(s => [...(s.anchor ? [s.anchor] : []), ...s.large, ...s.small]).forEach((p, i) => { p.ref = String(i + 1).padStart(2, '0') })
  return sheets
}
const placedOf = (s: Sheet) => [...(s.anchor ? [s.anchor] : []), ...s.large, ...s.small]
const refsOf = (sheets: Sheet[]) => { const r = sheets.flatMap(placedOf).map(p => p.ref); return r.length > 1 ? `Items ${r[0]}–${r.at(-1)}` : `Item ${r[0]}` }
const SECTION_TITLES = { sleep: 'Sleep & living', work: 'Work & storage' }

/** The collection's name in lines that fit the column: 42 points, smaller only for a name that needs more than two lines. */
export function titleLines(title: string, widthAt: (text: string, size: number) => number, width: number): { size: number; lines: string[] } {
  for (const size of [42, 36, 30, 24]) {
    const lines: string[] = []
    for (const word of title.split(' ')) {
      const joined = lines.length ? `${lines.at(-1)} ${word}` : word
      if (lines.length && widthAt(joined, size) <= width) lines[lines.length - 1] = joined
      else lines.push(word)
    }
    const fits = lines.every(l => widthAt(l, size) <= width) && (lines.length - 1) * size <= 76
    if (fits || size === 24) return { size, lines }
  }
  throw new Error('unreachable')
}

// ── A picture in its window ──────────────────────────────────────────────────────────────────────────────────────

export type ProductBox = { x0: number; y0: number; x1: number; y1: number }

/** Where the furniture is in a studio picture, as fractions: what differs from the off-white background in light or colour. A
 *  wall that only turns warmer or darker little by little is still background, however far it goes. */
export async function productBox(image: Buffer): Promise<ProductBox> {
  const { data, info: { width, height } } = await sharp(image).resize(240, 240, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x: number, y: number) => { const i = (y * width + x) * 3; return [data[i], data[i + 1], data[i + 2]] }
  const light = (p: number[]) => (p[0] + p[1] + p[2]) / 3, colour = (p: number[]) => Math.max(...p) - Math.min(...p)
  // The background is the middle value of the top edge; the furniture never fills it.
  const top = Array.from({ length: width }, (_, x) => at(x, 1))
  const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]
  const bgLight = middle(top.map(light)), bgColour = middle(top.map(colour))
  // The background is followed from the top edge for as long as each step is small; the furniture's edge is a jump.
  const near = (i: number, j: number) => [0, 1, 2].every(k => Math.abs(data[i * 3 + k] - data[j * 3 + k]) <= 6)
  const back = new Uint8Array(width * height).fill(1, 0, width), next = Array.from({ length: width }, (_, x) => x)
  for (let i = next.pop(); i !== undefined; i = next.pop()) {
    for (const j of [i % width ? i - 1 : -1, (i + 1) % width ? i + 1 : -1, i - width, i + width]) {
      if (j >= 0 && j < back.length && !back[j] && near(i, j)) { back[j] = 1; next.push(j) }
    }
  }
  const cols = new Array<number>(width).fill(0), rows = new Array<number>(height).fill(0)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = at(x, y)
    if (!back[y * width + x] && (bgLight - light(p) > 55 || colour(p) - bgColour > 14)) { cols[x]++; rows[y]++ }
  }
  const span = (v: number[]) => [v.findIndex(n => n > 1), v.findLastIndex(n => n > 1)]
  const [x0, x1] = span(cols), [y0, y1] = span(rows)
  if (x0 < 0 || y0 < 0) return { x0: 0, y0: 0, x1: 1, y1: 1 } // nothing found: treat all of it as furniture
  return { x0: x0 / width, y0: y0 / height, x1: (x1 + 1) / width, y1: (y1 + 1) / height }
}

/**
 * The picture fills its window, cut at the approved place; where that would cut the furniture it is moved, and where moving
 * is not enough it is made smaller, so no piece is ever cut. Returns the drawn size and its offset from the window's corner.
 */
export function fillWindow(iw: number, ih: number, w: number, h: number, box: ProductBox, focalY: number) {
  const scale = Math.min(Math.max(w / iw, h / ih), w / (iw * (box.x1 - box.x0)), h / (ih * (box.y1 - box.y0)))
  const along = (window: number, drawn: number, from: number, to: number, focal: number) => {
    if (drawn <= window) return (window - drawn) / 2
    const start = Math.min(Math.max((drawn - window) * focal, to * drawn - window), from * drawn)
    return -Math.min(Math.max(start, 0), drawn - window)
  }
  const dw = iw * scale, dh = ih * scale
  return { dw, dh, dx: along(w, dw, box.x0, box.x1, 0.5), dy: along(h, dh, box.y0, box.y1, focalY) }
}

// ── The pages ────────────────────────────────────────────────────────────────────────────────────────────────────

type Doc = PDFKit.PDFDocument
type Picture = { image: PDFKit.Mixins.ImageSrc; w: number; h: number; bytes: Buffer }

/** The whole catalogue as one PDF. `title` is the file's own title. */
export async function buildBook(entries: readonly BookEntry[], title: string): Promise<Buffer> {
  const doc: Doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false, info: { Title: title, Author: 'Best of Exports', Subject: 'Hotel furniture collection' } })
  const chunks: Buffer[] = []
  doc.on('data', (c: Buffer) => chunks.push(c))
  const finished = new Promise<void>((resolve, reject) => { doc.on('end', resolve); doc.on('error', reject) })
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, path.join(ASSETS, file))
  const logo = (doc as unknown as { openImage: (src: string) => { width: number; height: number } }).openImage(path.join(ASSETS, 'boe-logo-horizontal.png'))

  // Page numbers first: the guides and the contents page name pages that are not drawn yet.
  const collections = entries.filter(e => e.kind === 'collection')
  const contentsPages = contentsPagesFor(collections.length, entries.some(e => e.kind === 'boe' && linksToContents(e.page)))
  const firstCollection = entries.findIndex(e => e.kind === 'collection')
  const plans = new Map<BookCollection, { id: string; first: number; sheets: Sheet[] }>()
  let total = 0
  entries.forEach((e, i) => {
    if (i === firstCollection) total += contentsPages
    if (e.kind !== 'collection') { total++; return }
    const sheets = planSheets(e.pieces)
    plans.set(e, { id: `c${plans.size + 1}`, first: total + 1, sheets })
    total += 1 + sheets.length
  })
  const no = (n: number) => String(n).padStart(2, '0')

  // The approved drawing words.
  const widthOf = (s: string, font: Font, size: number) => doc.font(font).fontSize(size).widthOfString(s, { features: FEATURES })
  const text = (s: string, x: number, y: number, size = 10, font: Font = 'Sans', color = INK, align: 'left' | 'center' | 'right' = 'left', characterSpacing = 0) => {
    const w = widthOf(s, font, size)
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x
    doc.fillColor(color).text(s, x0, y, { lineBreak: false, baseline: 'alphabetic', features: FEATURES, characterSpacing })
    return { x: x0, w }
  }
  /** The words, cut with "…" when they are wider than the room for them. */
  const cut = (s: string, font: Font, size: number, room: number) => {
    if (widthOf(s, font, size) <= room) return s
    let n = s.length
    while (n > 1 && widthOf(`${s.slice(0, n).trimEnd()}…`, font, size) > room) n--
    return `${s.slice(0, n).trimEnd()}…`
  }
  const tracking = (s: string, x: number, y: number, size: number, color: string, space: number) => text(s, x, y, size, 'SansBold', color, 'left', space)
  const rule = (y: number) => doc.lineWidth(0.55).strokeColor(HAIR).moveTo(M, y).lineTo(W - M, y).stroke()
  const external = (s: string, x: number, y: number, url: string, size: number, align: 'center' | 'right') => {
    const at = text(s, x, y, size, 'Sans', MUTED, align)
    doc.link(at.x, y - 10, at.w, 14, url)
  }
  const window = (x: number, y: number, w: number, h: number, draw: () => void) => { doc.save().rect(x, y, w, h).clip(); draw(); doc.restore() }
  const contain = (p: Picture, x: number, y: number, w: number, h: number) => {
    const s = Math.min(w / p.w, h / p.h), dw = p.w * s, dh = p.h * s
    doc.image(p.image, x + (w - dw) / 2, y + (h - dh) / 2, { width: dw, height: dh })
  }
  const fill = async (p: Picture, x: number, y: number, w: number, h: number, focalY: number) => {
    const at = fillWindow(p.w, p.h, w, h, await productBox(p.bytes), focalY)
    window(x, y, w, h, () => doc.image(p.image, x + at.dx, y + at.dy, { width: at.dw, height: at.dh }))
  }
  let page = 0
  const newPage = () => { doc.addPage({ size: [W, H], margin: 0 }); doc.rect(0, 0, W, H).fill(PAPER); doc.translate(0, NUDGE); page++ }
  const footer = (back?: { label: string; to: string }) => {
    rule(548)
    text(`${no(page)}  /  ${no(total)}`, M, 571, 8.5, 'SansBold')
    if (back) {
      const at = text(back.label, M + 66, 571, 8.5, 'Sans', MUTED)
      doc.goTo(at.x, 557, at.w + 10, 19, back.to)
    }
    external(SITE, W / 2, 571, `https://${SITE}`, 8.5, 'center')
    const s = Math.min(112 / logo.width, 25 / logo.height), dw = logo.width * s, dh = logo.height * s
    doc.image(logo as unknown as PDFKit.Mixins.ImageSrc, W - M - dw, 568 - dh / 2, { width: dw, height: dh })
  }
  const heading = (title: string, right: string, below: string) => {
    const w = widthOf(title, 'Editorial', 34)
    text(title, M, 53, 34, 'Editorial')
    text(cut(right, 'Editorial', 13, W - 2 * M - w - 24), W - M, 30, 13, 'Editorial', INK, 'right')
    text(below, W - M, 49, 8.2, 'Sans', MUTED, 'right')
    rule(65)
  }

  const contents = () => {
    for (let n = 0; n < contentsPages; n++) {
      newPage()
      if (n === 0) { doc.addNamedDestination('contents', 'Fit'); doc.outline.addItem('Contents') }
      heading('Contents', 'Hotel furniture collections', `${collections.length} COLLECTION${collections.length === 1 ? '' : 'S'}`)
      collections.slice(n * 2 * CONTENTS_ROWS, (n + 1) * 2 * CONTENTS_ROWS).forEach((c, i) => {
        const x = M + Math.floor(i / CONTENTS_ROWS) * (PANEL + GAP), y = 100 + (i % CONTENTS_ROWS) * 39
        const plan = plans.get(c)!
        text(no(plan.first), x, y, 9.5, 'SansBold', ORANGE)
        text(cut(c.title, 'Editorial', 16, PANEL - 25), x + 25, y, 16, 'Editorial')
        text(`${c.edition}, ${c.pieces.length} ${c.pieces.length === 1 ? 'design' : 'designs'}`, x + 25, y + 12, 8, 'Sans', MUTED)
        doc.goTo(x, y - 15, PANEL, 31, `${plan.id}-overview`)
      })
      footer()
    }
  }

  const overview = async (c: BookCollection, pics: Map<string, Picture>) => {
    const { id, first, sheets } = plans.get(c)!
    newPage()
    doc.addNamedDestination(`${id}-overview`, 'Fit')
    tracking('HOTEL FURNITURE COLLECTIONS', M, 29, 8, MUTED, 0.8)
    text(c.edition, W - M, 29, 9, 'Sans', MUTED, 'right')
    rule(40)
    // One or two room views; where one is missing, the bed's own picture stands in, named for what it is.
    const views = [...c.rooms, ...c.pieces.filter(p => BEDS.includes(p.key)).map(p => ({ key: p.key, caption: p.name }))].filter(v => pics.has(v.key)).slice(0, 2)
    const heroW = 518, heroH = heroW * ROOM_SHAPE, edge = 55 + heroH
    const rx = M + heroW + 20, rw = W - M - rx, smallH = rw * ROOM_SHAPE
    const spots: [x: number, y: number, w: number, h: number][] = [[M, 55, heroW, heroH], [rx, Math.round((edge - smallH) * 100) / 100, rw, smallH]]
    for (const [i, v] of views.entries()) {
      // A room is shown whole; a bed standing in fills the same place, so the page keeps its edges.
      if (BEDS.includes(v.key)) await fill(pics.get(v.key)!, ...spots[i], 0.6)
      else contain(pics.get(v.key)!, ...spots[i])
      text(v.caption, spots[i][0], edge + 13, 8.3, 'Sans', MUTED)
    }
    tracking('GUEST ROOM COLLECTION', rx, 67, 8, ORANGE, 0.9)
    const name = titleLines(c.title, (s, size) => widthOf(s, 'Editorial', size), rw)
    const leading = name.size === 42 ? 40 : name.size, top = 67 + name.size * 43 / 42
    name.lines.forEach((line, i) => text(cut(line, 'Editorial', name.size, rw), rx, top + i * leading, name.size, 'Editorial'))
    const under = top + (name.lines.length - 1) * leading
    const has = (key: string) => c.pieces.some(p => p.key === key)
    const beds = has(BED_PIECE) && has('bed_twin') ? 'King and twin room configurations' : has('bed_twin') ? 'Twin room configuration' : has(BED_PIECE) ? 'King room configuration' : ''
    if (beds) text(beds, rx, under + 23)
    text(`${c.pieces.length} coordinated furniture ${c.pieces.length === 1 ? 'design' : 'designs'}`, rx, under + (beds ? 42 : 23), 10, 'Sans', MUTED)

    rule(437)
    tracking('COLLECTION GUIDE', M, 454, 7.6, MUTED, 0.8)
    const sections = (['sleep', 'work'] as const).filter(s => sheets.some(x => x.section === s))
    sections.forEach((section, i) => {
      const y = 477 + i * 34
      text(no(first + 1 + sheets.findIndex(s => s.section === section)), M, y, 9.5, 'SansBold', ORANGE)
      text(SECTION_TITLES[section], M + 25, y, 16, 'Editorial')
      text(refsOf(sheets.filter(s => s.section === section)), M + 25, y + 12, 8, 'Sans', MUTED)
      doc.goTo(M, y - 16, 210, 31, `${id}-${section}`)
    })
    const finishes = c.finishes.filter(f => f.name)
    if (finishes.length) {
      const fw = 132, fg = 12, fx = 268
      tracking('FINISH DETAILS', fx, 454, 7.6, MUTED, 0.8)
      if (finishes.some(f => f.piece && pics.has(f.piece))) text('From collection imagery', fx + 2 * fw + fg, 454, 7, 'Sans', MUTED, 'right')
      finishes.forEach((f, i) => {
        const x = fx + i * (fw + fg), p = f.piece ? pics.get(f.piece) : undefined
        // A finish with no picture is its name only: no swatch is ever made up.
        if (p) window(x, 463, fw, 51, () => { const s = fw / (CROP_W * p.w); doc.image(p.image, x - f.x * p.w * s, 463 - f.y * p.h * s, { width: p.w * s, height: p.h * s }) })
        text(cut(f.name, 'Sans', 8.8, fw), x, p ? 528 : 478, 8.8)
      })
    }
    text('PROJECT ENQUIRIES', W - M, 454, 7.8, 'SansBold', MUTED, 'right')
    external(EMAIL, W - M, 478, `mailto:${EMAIL}`, 10, 'right')
    text(PHONE, W - M, 495, 10, 'Sans', INK, 'right')
    text('Click item numbers to enquire by email.', W - M, 524, 7.6, 'Sans', MUTED, 'right')
    footer(contentsPages ? { label: 'Contents', to: 'contents' } : undefined)
  }

  /** The reference, name and size under a picture; the reference and name open an enquiry for this piece. */
  const label = (c: BookCollection, p: Placed, x: number, y: number, w: number) => {
    text(p.ref, x, y, 9, 'SansBold', ORANGE)
    text(cut(p.name, 'SansBold', 11.5, w - 24), x + 24, y, 11.5, 'SansBold')
    if (p.code) {
      // A real product code goes before the size, on its line, so a long one never runs into the name.
      const size = widthOf(p.size, 'Sans', 9)
      const at = text(cut(p.code, 'SansBold', 9, Math.max(w - 24 - size - 8, 40)), x + 24, y + 14, 9, 'SansBold', ORANGE)
      text(p.size, at.x + at.w + 8, y + 14, 9, 'Sans', MUTED)
    } else text(p.size, x + 24, y + 14, 9, 'Sans', MUTED)
    const item = p.code ? `${p.code}` : `Item ${p.ref}`
    const subject = encodeURIComponent(`${c.title} | ${item} | ${p.name}`)
    const body = encodeURIComponent(`Hello BOE, I would like further details for ${c.title}, ${p.code ? item : `item ${p.ref}`}: ${p.name}.`)
    doc.link(x, y - 13, w, 17, `mailto:${EMAIL}?subject=${subject}&body=${body}`)
  }

  const productPage = async (c: BookCollection, sheet: Sheet, isFirst: boolean, pics: Map<string, Picture>) => {
    const { id } = plans.get(c)!
    newPage()
    if (isFirst) doc.addNamedDestination(`${id}-${sheet.section}`, 'Fit')
    heading(SECTION_TITLES[sheet.section], c.title, `${c.edition.toUpperCase()}  /  ${refsOf([sheet]).toUpperCase()}`)
    const card = async (p: Placed, x: number, y: number, w: number, h: number, focalY: number | null) => {
      const pic = pics.get(p.key)
      if (pic) { if (focalY === null) contain(pic, x, y, w, h); else await fill(pic, x, y, w, h, focalY) }
      label(c, p, x, y + h + 15, w)
    }
    const beds = placedOf(sheet).some(p => BEDS.includes(p.key))
    if (sheet.anchor) {
      await card(sheet.anchor, M, 80, 244, 371, 0.5)
      const x = M + 260, w = W - M - x, two = (w - 12) / 2, three = (w - 24) / 3, h3 = three * PIECE_SHAPE
      for (const [i, p] of sheet.large.entries()) await card(p, x + i * (two + 12), 80, two, two * PIECE_SHAPE, null)
      for (const [i, p] of sheet.small.entries()) await card(p, x + i * (three + 12), 451 - h3, three, h3, null)
      rule(500)
      text('Dimensions: W × D × H in inches. Item references apply to this collection.', M, 517, 8.8, 'Sans', MUTED)
      text(`Construction: ${c.construction.charAt(0).toLowerCase()}${c.construction.slice(1)}.`, M, 531, 9, 'Sans', MUTED)
      text('Click an item number to enquire.', W - M, 531, 7.8, 'Sans', MUTED, 'right')
    } else {
      // With no small row under them the two large pictures are shown whole.
      const h = sheet.small.length ? 240 : PANEL * PIECE_SHAPE
      for (const [i, p] of sheet.large.entries()) await card(p, M + i * (PANEL + GAP), 77, PANEL, h, 0.6)
      for (const [i, p] of sheet.small.entries()) await card(p, M + i * (COL + GAP), 359, COL, COL * PIECE_SHAPE, null)
      text(`Dimensions: W × D × H in inches${beds ? '; bed sizes refer to mattresses' : ''}.`, M, 539, 7.8, 'Sans', MUTED)
      text('Click an item number to enquire.', W - M, 539, 7.8, 'Sans', MUTED, 'right')
    }
    footer({ label: 'Collection overview', to: `${id}-overview` })
  }

  const open = async (bytes: Buffer): Promise<Picture> => {
    const { width = 0, height = 0 } = await sharp(bytes).metadata()
    return { image: (doc as unknown as { openImage: (src: Buffer) => PDFKit.Mixins.ImageSrc }).openImage(bytes), w: width, h: height, bytes }
  }

  for (const [i, entry] of entries.entries()) {
    if (i === firstCollection) contents()
    if (entry.kind === 'page') {
      const p = await open(await entry.image())
      newPage()
      // A page made at A4 landscape (within 2%) goes edge to edge; any other shape is shown whole on the paper colour.
      const a4 = Math.abs((p.w / p.h) / (W / H) - 1) < 0.02
      if (a4) doc.image(p.image, 0, 0, { width: W, height: H })
      else contain(p, 0, 0, W, H)
      continue
    }
    if (entry.kind === 'boe') {
      const photos = new Map(await Promise.all([...await entry.photos()].map(async ([key, p]) => [key, { ...await open(p.bytes), replaced: p.replaced }] as const)))
      newPage()
      doc.outline.addItem(entry.label)
      const ink: Omit<BoeInk, 'footer'> = {
        doc, text, window, photo: key => photos.get(key)!,
        logo: (x, y, w, align) => doc.image(logo as unknown as PDFKit.Mixins.ImageSrc, align === 'left' ? x : x - w, y, { width: w, height: w * logo.height / logo.width }),
      }
      drawBoePage(entry.page, { ...ink, footer: () => drawBoeFooter(ink, `${no(page)}  /  ${no(total)}`, contentsPages > 0, logo.height / logo.width) })
      continue
    }
    const pics = new Map(await Promise.all([...await entry.pictures()].map(async ([key, bytes]) => [key, await open(bytes)] as const)))
    const { sheets } = plans.get(entry)!
    await overview(entry, pics)
    const mark = doc.outline.addItem(`${entry.title} - Collection overview`)
    for (const [n, sheet] of sheets.entries()) {
      const isFirst = sheets.findIndex(s => s.section === sheet.section) === n
      await productPage(entry, sheet, isFirst, pics)
      if (isFirst) mark.addItem(SECTION_TITLES[sheet.section])
    }
  }
  doc.end()
  await finished
  return Buffer.concat(chunks)
}

// Hotel Catalog, step 4: the catalog PDF to send to a hotel. SERVER ONLY (PDFKit, sharp).
//
// Pages, A4 landscape: a cover, one page per locked room picture, one product sheet per locked piece, and a back
// page with BOE's address. No prices (owner decision, 3 Dec 2026: they change per order).
//
// THE PRODUCT SHEET (owner, 4 Dec 2026, from a reference sheet he liked): the picture on the left; on the right a
// product code, the name in spaced capitals, one plain line and a details table. Only the king bed page has a
// dimension view (front and side, in mm): "We will only have this dimension view for the bed. Rest all the
// products will be one image only".
//
// WHY THE SIZE BUDGET: the PDF is sent on WhatsApp and email, and a Vercel function cannot answer with more than
// about 4.5 MB. So the pictures are put in at a print-friendly size first and made smaller only if the whole file
// would not fit (MAX_PDF_BYTES). The full 4K pictures are downloaded separately.

import sharp from 'sharp'
import { BED_PIECE } from './catalog'
import { pieceOf, type Piece } from './pieces'
export { MAX_FINISH } from './catalog'
import { bedKingBoxes, outerSize, type Box } from './sizeGuide'
import type { Sizes } from './sizes'

// PDFKit is a CJS module. Next.js may wrap it so the constructor lands on .default.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocumentRaw = require('pdfkit')
const PDFDocument: typeof import('pdfkit') = PDFDocumentRaw.default ?? PDFDocumentRaw

export const MAX_PDF_BYTES = 4_200_000
export const MATERIALS = 'Solid wood and plywood with wood veneer'
/** Tried in order until the file fits: the long side of each picture in pixels, and the JPEG quality. */
export const PICTURE_STEPS: readonly (readonly [number, number])[] = [[1800, 82], [1500, 76], [1200, 70], [1000, 64]]
/** The collection code typed on the card, e.g. "T1": each piece's code is BOE-T1-KB, BOE-T1-ST, ... */
export const CODE = /^[A-Z0-9-]{1,10}$/

/**
 * Each piece's code letters, one plain line and its features. True for every collection: every piece is made
 * from the same fixed design words (pieces.ts); the beds and the bedside table copy the real bed, so their
 * lines stay general. The pantry unit's features are its note.
 */
export const SHEETS: Record<string, { code: string; line: string; features?: string }> = {
  bed_king: { code: 'KB', line: 'A king bed with its headboard and a bedside table on each side, made as one matching set.', features: 'Headboard, bed base and bedside tables in one wood and one upholstery' },
  bed_twin: { code: 'TB', line: 'Two single beds under one continuous headboard, with one bedside table between them.', features: 'One headboard runs behind both beds and the bedside table' },
  bedside: { code: 'BS', line: 'A bedside table that matches the bed, with one drawer and an open niche below.', features: 'Flush drawer with a recessed finger pull; open niche' },
  study_table: { code: 'ST', line: 'A writing desk on four straight legs, with one drawer under the top.', features: 'Centre drawer in a slim apron; cable grommet near the back' },
  study_chair: { code: 'SC', line: 'A desk chair without arms, with an upholstered seat and a wood-framed upholstered back.', features: 'Tapered solid-wood legs; hand-hold slot in the top rail of the back' },
  wardrobe: { code: 'WR', line: 'A two-door wardrobe on a recessed plinth.', features: 'Full-height doors with one shared finger pull where they meet' },
  lounge_chair: { code: 'LC', line: 'A lounge chair on an exposed wooden frame, with loose seat and back cushions.', features: 'Flat wooden armrests; piped cushions' },
  coffee_table: { code: 'CT', line: 'A low rectangular coffee table for the sofa.', features: 'Solid top on four short square legs' },
  coffee_table_round: { code: 'RT', line: 'A low round coffee table with an open shelf.', features: 'Four slim round legs; round shelf below the top' },
  bench: { code: 'BN', line: 'A bed-end bench with an upholstered seat.', features: 'Solid-wood frame with a slim apron; no back or arms' },
  luggage_rack: { code: 'LR', line: 'A luggage rack with a slatted top and a shoe shelf below.', features: 'Low back rail that keeps a suitcase off the wall' },
  pantry_unit: { code: 'PU', line: 'A minibar cabinet for a mini fridge, with a marble top.' },
  tv_unit: { code: 'TV', line: 'A low, long TV console on four legs.', features: 'Slim cabinet lifted on 6-inch legs, open underneath' },
  sofa: { code: 'SF', line: 'A two-seater sofa on an exposed wooden base.', features: 'Loose seat and back cushions with piped edges' },
}

const ADDRESS = 'B-7, Trade World, Basni Phase-II, Jodhpur, Rajasthan 342005, India'
const CONTACT = '+91 80030 34966   |   info@bestofexports.com   |   bestofexports.com'
const RED = '#BC4B35'
const DARK = '#2B2622'
const GRAY = '#7A716A'
const INK = '#5A524B'
const PAPER = '#FAF7F2'

/** Millimetres, to the nearest 5. */
const mm = (inches: number) => Math.round((inches * 25.4) / 5) * 5
const both = (...inches: number[]) => `${inches.map(mm).join(' x ')} mm (${inches.join(' x ')} in)`

/** What a piece's page says about it, as [label, value] rows. `sizes` = the sizes its picture was MADE at. */
export function specRows(piece: Piece, finish: string, sizes: Sizes): [string, string][] {
  const rows: [string, string][] = [
    ['Design style', 'Contemporary hospitality'],
    ['Application', 'Hotel guest rooms, deluxe rooms, business hotels and resorts'],
  ]
  const z = sizes[piece.key]
  const side = both(sizes.bedside.w, sizes.bedside.d, sizes.bedside.h)
  if (piece.key === BED_PIECE) {
    rows.push(['Overall (W x D x H)', both(...outerSize(bedKingBoxes('wide', sizes)))], ['Mattress', both(z.w, z.l)], ['Bedside tables', `One each side, ${side}`])
  } else if (piece.key === 'bed_twin') {
    rows.push(['Mattresses', `Two, each ${both(z.w, z.l)}`], ['Bedside table', `One between the beds, ${side}`])
  } else {
    rows.push(['Size (W x D x H)', both(...outerSize(piece.boxes('wide', sizes)))])
    if (z.seat !== undefined) rows.push(['Seat height', both(z.seat)])
  }
  const features = piece.note ?? SHEETS[piece.key]?.features
  if (features) rows.push(['Features', features])
  rows.push(['Materials', MATERIALS])
  const typed = finish.replace(/\s+/g, ' ').trim()
  if (typed) rows.push(['Finish', typed])
  return rows
}

/** The piece's code on its page, or null when no collection code was typed. */
export const pieceCode = (collectionCode: string, key: string) =>
  collectionCode && SHEETS[key] ? `BOE-${collectionCode}-${SHEETS[key].code}` : null

/**
 * The king bed's dimension view, in inches, from the sizes its picture was made at. The headboard is drawn
 * behind the bedside tables: the app does not keep which headboard width was chosen, and Trial 1 is this one.
 */
export function bedDimensions(sizes: Sizes) {
  const boxes = bedKingBoxes('wide', sizes)
  const [overallWidth, overallDepth, height] = outerSize(boxes)
  const base = boxes[1]
  return { boxes, overallWidth, overallDepth, height, bedWidth: base[3], bedLeft: base[0] }
}

export type CatalogPdfInput = {
  title: string
  finish: string
  /** The collection code, already checked against CODE, or '' for no product codes. */
  code: string
  logo: Buffer | null
  /** The cover picture: the first room picture, or the bed. */
  cover: Buffer
  rooms: { label: string; image: Buffer }[]
  /** In catalog order; the key must be one of PIECES. `sizes` = the sizes the picture was made at. */
  pieces: { key: string; image: Buffer; sizes: Sizes }[]
}

/** One picture made small enough for the PDF. Same shape, never enlarged. */
const shrink = (image: Buffer, longSide: number, quality: number) =>
  sharp(image).rotate().resize(longSide, longSide, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality, mozjpeg: true }).toBuffer()

/** The PDF, made as large as fits MAX_PDF_BYTES. Null when even the smallest step does not fit. */
export async function buildCatalogPdf(input: CatalogPdfInput): Promise<Buffer | null> {
  for (const [longSide, quality] of PICTURE_STEPS) {
    const [cover, rooms, pieces] = await Promise.all([
      shrink(input.cover, longSide, quality),
      Promise.all(input.rooms.map(async r => ({ ...r, image: await shrink(r.image, longSide, quality) }))),
      Promise.all(input.pieces.map(async p => ({ ...p, image: await shrink(p.image, longSide, quality) }))),
    ])
    const pdf = await drawCatalog({ ...input, cover, rooms, pieces })
    if (pdf.byteLength <= MAX_PDF_BYTES) return pdf
  }
  return null
}

/** Draws the pages. The pictures go in as given. Every text call stays above the page foot, so no page spills. */
export function drawCatalog(input: CatalogPdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: input.title, Author: 'Best of Exports' } })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    const W = doc.page.width   // 841.89
    const H = doc.page.height  // 595.28
    const M = 36
    let page = 1

    const paper = () => doc.rect(0, 0, W, H).fill(PAPER)
    const footer = () => {
      const y = H - 30
      doc.moveTo(M, y - 8).lineTo(W - M, y - 8).strokeColor(RED).lineWidth(0.6).stroke()
      doc.font('Helvetica').fontSize(8).fillColor(GRAY)
        .text(input.title, M, y, { width: W / 2, lineBreak: false })
        .text(String(page), W / 2, y, { width: W / 2 - M, align: 'right', lineBreak: false })
    }
    const next = () => { doc.addPage({ size: 'A4', layout: 'landscape', margin: 0 }); page++; paper() }
    const heading = (text: string) => doc.font('Times-Roman').fontSize(22).fillColor(DARK).text(text, M, M - 4, { width: W - 2 * M, lineBreak: false })

    // Cover: the picture across the top, the title and the logo below it.
    paper()
    doc.image(input.cover, M, M, { fit: [W - 2 * M, 410], align: 'center', valign: 'center' })
    doc.font('Times-Roman').fontSize(30).fillColor(DARK).text(input.title, M, 462, { width: W - 2 * M - 200, height: 70, ellipsis: true })
    doc.font('Helvetica').fontSize(8.5).fillColor(GRAY).text('HOTEL GUEST ROOM FURNITURE', M, doc.y + 6, { characterSpacing: 3, lineBreak: false })
    if (input.logo) doc.image(input.logo, W - M - 180, 470, { fit: [180, 46], align: 'right' })
    doc.moveTo(M, H - 38).lineTo(W - M, H - 38).strokeColor(RED).lineWidth(0.6).stroke()
    doc.font('Helvetica').fontSize(8).fillColor(GRAY).text(CONTACT, M, H - 30, { width: W - 2 * M, align: 'right', lineBreak: false })

    // One page per room picture.
    for (const room of input.rooms) {
      next()
      heading(room.label)
      doc.image(room.image, M, 70, { fit: [W - 2 * M, H - 70 - 48], align: 'center', valign: 'center' })
      footer()
    }

    // One product sheet per piece: the picture on the left, the code, name, line and details on the right.
    const picW = 430
    const x = M + picW + 30
    const cw = W - M - x
    for (const { key, image, sizes } of input.pieces) {
      const piece = pieceOf(key)
      if (!piece) continue
      const isBed = key === BED_PIECE
      next()
      // The bed leaves the lower part of the page to its dimension view.
      doc.image(image, M, M, isBed ? { fit: [picW, 300], align: 'center' } /* no valign: the top is the default */ : { fit: [picW, H - M - 56], align: 'center', valign: 'center' })
      const code = pieceCode(input.code, key)
      doc.font('Times-Roman').fontSize(30).fillColor(DARK).text(code ?? piece.label, x, M + 4, { width: cw, lineBreak: false })
      doc.font('Helvetica').fontSize(8.5).fillColor(GRAY).text((isBed ? 'King bed set' : piece.label).toUpperCase(), x, M + 44, { characterSpacing: 3, lineBreak: false })
      doc.moveTo(x, M + 62).lineTo(x + 40, M + 62).strokeColor(RED).lineWidth(0.8).stroke()
      const line = SHEETS[key]?.line
      if (line) doc.font('Helvetica').fontSize(10).fillColor(DARK).text(line, x, M + 72, { width: cw, lineGap: 2 })
      let y = Math.max(doc.y, M + 72) + 14
      for (const [label, value] of specRows(piece, input.finish, sizes)) {
        doc.font('Helvetica').fontSize(8.5).fillColor(GRAY).text(label, x, y, { width: 92 })
        doc.font('Helvetica').fontSize(8.5).fillColor(DARK).text(value, x + 98, y, { width: cw - 98, height: 40, ellipsis: true })
        y = Math.max(doc.y, y + 11) + 5
      }
      if (isBed) drawBed(sizes)
      footer()
    }

    // The king bed's dimension view across the lower part of the page: front and side, nearer blocks over
    // farther ones, sizes in mm.
    function drawBed(sizes: Sizes) {
      const { boxes, overallWidth, overallDepth, height, bedWidth, bedLeft } = bedDimensions(sizes)
      const top = 372
      doc.font('Helvetica').fontSize(7.5).fillColor(GRAY).text('TECHNICAL DRAWING  (APPROXIMATE DIMENSIONS, MM)', M, top - 22, { characterSpacing: 1.5, lineBreak: false })
      const k = 100 / height
      const ground = top + 30 + height * k
      const block = (left: number, b: Box, along: number, length: number) =>
        doc.lineWidth(0.6).rect(left + along * k, ground - (b[2] + b[5]) * k, length * k, b[5] * k).fillAndStroke(PAPER, INK)
      const across = (x1: number, x2: number, yy: number, label: string, above: boolean) => {
        doc.lineWidth(0.4).strokeColor(GRAY).moveTo(x1, yy).lineTo(x2, yy).stroke()
        for (const e of [x1, x2]) doc.moveTo(e, yy - 3).lineTo(e, yy + 3).stroke()
        doc.font('Helvetica').fontSize(7.5).fillColor(DARK).text(label, x1, yy + (above ? -11 : 4), { width: x2 - x1, align: 'center', lineBreak: false })
      }
      const upright = (xx: number) => {
        const mid = ground - (height * k) / 2
        doc.lineWidth(0.4).strokeColor(GRAY).moveTo(xx, ground).lineTo(xx, ground - height * k).stroke()
        for (const e of [ground, ground - height * k]) doc.moveTo(xx - 3, e).lineTo(xx + 3, e).stroke()
        doc.save().rotate(-90, { origin: [xx - 6, mid] })
        doc.font('Helvetica').fontSize(7.5).fillColor(DARK).text(String(mm(height)), xx - 26, mid - 8, { width: 40, align: 'center', lineBreak: false })
        doc.restore()
      }
      const fx = M + 30
      for (const b of [...boxes].sort((p, q) => q[1] - p[1])) block(fx, b, b[0], b[3]) // farthest (back) first
      across(fx, fx + overallWidth * k, ground - height * k - 10, String(mm(overallWidth)), true)
      across(fx + bedLeft * k, fx + (bedLeft + bedWidth) * k, ground + 10, `${mm(bedWidth)} (bed width)`, false)
      upright(fx - 12)
      const sx = fx + overallWidth * k + 80
      for (const b of [...boxes].sort((p, q) => (p[0] + p[3]) - (q[0] + q[3]))) block(sx, b, b[1], b[4]) // seen from the right
      across(sx, sx + overallDepth * k, ground + 10, `${mm(overallDepth)} (overall depth)`, false)
      upright(sx + overallDepth * k + 26)
      doc.font('Helvetica').fontSize(7).fillColor(GRAY)
        .text('FRONT', fx, ground + 32, { width: overallWidth * k, align: 'center', characterSpacing: 1.5, lineBreak: false })
        .text('SIDE', sx, ground + 32, { width: overallDepth * k, align: 'center', characterSpacing: 1.5, lineBreak: false })
    }

    // Back page: who makes it.
    next()
    if (input.logo) doc.image(input.logo, M, 200, { fit: [260, 66] })
    doc.font('Times-Roman').fontSize(22).fillColor(DARK).text('Best of Exports', M, 296)
    doc.font('Helvetica').fontSize(11).fillColor(GRAY).text(ADDRESS, M, doc.y + 8).text(CONTACT, M, doc.y + 6)
    footer()

    doc.end()
  })
}

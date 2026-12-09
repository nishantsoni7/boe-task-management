// DRAWING THE CONFIRMED ORDER PDF.
//
// THIS FILE DECIDES NOTHING. What the document SAYS and where its pages break
// were decided by ./confirmedPdf, in pure functions with their own tests. This
// takes that model and puts ink on it.
//
// NODE ONLY. pdfkit is a CommonJS module that loads its font metrics through
// fs.readFileSync relative to its own directory, which is why next.config.ts
// lists it in serverExternalPackages. Nothing in a browser imports this file.
//
// THE SAME SETUP THE SHOWROOM QUOTATION PDF ALREADY USES — pdfkit, sharp, A4 at
// a 36pt margin, Helvetica, the BOE red. Deliberately: this is the second
// document the business sends, and the two should look like they came from the
// same company. No new PDF dependency, no headless browser, no conversion
// service.

import sharp from 'sharp'

import {
  PDF_COMMERCIAL_TITLE,
  PDF_FABRIC_LABEL,
  PDF_TERMS_TITLE,
  PDF_BILL_TO_TITLE,
  PDF_MARGIN,
  PDF_ORDER_NUMBER_LABEL,
  PDF_PAGE_HEIGHT,
  PDF_PAGE_WIDTH,
  PDF_PAYMENT_TITLE,
  PDF_PRODUCTS_TITLE,
  PDF_PRODUCT_COLUMNS,
  PDF_SHIP_TO_TITLE,
  PDF_TABLE_HEAD_HEIGHT,
  PDF_TITLE,
  paginateProductRows,
  toPdfText,
  type ConfirmedPdfModel,
  type PdfField,
  type PdfPage,
  type PdfProductRow,
} from './confirmedPdf'
import {
  PDF_GALLERY_CAPTION_H,
  PDF_GALLERY_COLUMNS,
  PDF_GALLERY_HEADING_H,
  PDF_GALLERY_IMAGE_H,
  PDF_GALLERY_BAND_H,
  PDF_GALLERY_TITLE,
  PDF_GALLERY_TOP,
  paginateGallery,
  type PdfGalleryBlock,
  type PdfGalleryPage,
} from './confirmedPdfGallery'

// pdfkit is CJS; Next may wrap it so the constructor lands on `.default`. The
// same two lines the showroom quotation route already uses.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocumentRaw = require('pdfkit')
const PDFDocument: typeof import('pdfkit') = PDFDocumentRaw.default ?? PDFDocumentRaw

// ── Palette ───────────────────────────────────────────────────────────────────
// Derived from the BOE logo, and identical to the quotation PDF's.

const RED = '#BC4B35'
const DARK = '#1F2937'
const GRAY = '#6B7280'
const LGRAY = '#9CA3AF'
const BORDER = '#E5E7EB'

const L = PDF_MARGIN
const R_EDGE = PDF_PAGE_WIDTH - PDF_MARGIN
const CONTENT_W = R_EDGE - L

/** Where the header block ends on page 1, and on a continuation page. Handed to
 *  the paginator so the plan and the drawing agree about how much room the
 *  header takes. */
export const FIRST_PAGE_TOP = 300
export const LATER_PAGE_TOP = 64

/** Space the commercial summary and the payment block need after the last
 *  product row.
 *
 *  RAISED for the two statements the tail now carries — the fabric
 *  responsibility line inside the figures, and the commercial terms
 *  paragraph beneath them. The paginator reserves this much before deciding
 *  whether another product row fits, so a tail that grew without this
 *  growing would run off the last page. */
export const TAIL_HEIGHT = 300

// ── Images ────────────────────────────────────────────────────────────────────

/**
 * How the renderer gets a product photograph.
 *
 * A FUNCTION, not a storage client, for the same reason confirmedExcel takes an
 * ObjectReader: the tests exercise every image path — present, absent, corrupt —
 * without a network, and this module has no way to reach storage on its own.
 */
export type PdfImageLoader = (row: number) => Promise<Uint8Array | null>

/**
 * Bytes pdfkit will actually accept, or null.
 *
 * pdfkit embeds PNG and JPEG. Anything else — WEBP in particular, which the PI
 * pipeline stores — goes through sharp. A DECODE FAILURE IS NEVER FATAL: the
 * cell simply draws its empty box, exactly as the screen does for a picture it
 * could not sign. A missing thumbnail is a blemish; a failed Order document is
 * an incident.
 */
export async function toEmbeddableImage(bytes: Uint8Array | null): Promise<Buffer | null> {
  if (!bytes || bytes.length < 12) return null
  const b = Buffer.from(bytes)

  // PNG: 89 50 4E 47
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return b
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return b

  try {
    // Everything else — WEBP, TIFF, an unexpected format — is normalised to
    // JPEG. `failOn: 'none'` so a slightly malformed but decodable image still
    // produces a picture rather than an exception.
    return await sharp(b, { failOn: 'none' }).jpeg({ quality: 82 }).toBuffer()
  } catch {
    // Deliberately swallowed, and deliberately not logged with the bytes: an
    // image that will not decode is a blank cell, not a failed document.
    return null
  }
}

// ── Determinism ───────────────────────────────────────────────────────────────

/**
 * PDF metadata, PINNED.
 *
 * pdfkit stamps CreationDate and ModDate from the clock, which makes two runs
 * over identical inputs produce different bytes and therefore different hashes.
 * That would make the recorded sha256 meaningless as an identity — two
 * regenerations of the same version could never be compared.
 *
 * So both dates are ONE FIXED INSTANT, the Unix epoch, and the caller cannot
 * supply another (20270122000000). They used to be the Order's confirm date —
 * the internal confirmation date, which no client document may carry — and a
 * PDF's CreationDate is one "Document properties" click away for any client.
 * The tests assert that two renders of one model come out byte-identical, and
 * that no other date is stamped.
 */
export const CLIENT_PDF_DATE = new Date(0)

export type PdfMetadata = {
  /** Shown in a reader's title bar and in file listings. */
  title: string
}

// ── The render ────────────────────────────────────────────────────────────────

export type RenderConfirmedPdfInput = {
  model: ConfirmedPdfModel
  /** Null for an Order whose images could not be reached at all. */
  loadImage?: PdfImageLoader | null
  metadata: PdfMetadata
  /** The BOE mark, already read from disk. Optional: a missing logo falls back
   *  to the wordmark, exactly as the quotation PDF does. */
  logo?: Uint8Array | null
  /** Customization pictures, printed on pages after the totals. */
  gallery?: readonly PdfGalleryBlock[]
  /** Reads one gallery picture by its storage key; null when it cannot be read. */
  loadGalleryImage?: ((path: string) => Promise<Uint8Array | null>) | null
}

/** A gallery picture shrunk to what a 3-up grid needs, so a PI with many pictures stays a sensible size. */
async function toGalleryImage(bytes: Uint8Array | null): Promise<Buffer | null> {
  if (!bytes || bytes.length < 12) return null
  try {
    return await sharp(Buffer.from(bytes), { failOn: 'none' })
      .rotate().resize(600, 600, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
  } catch {
    return null
  }
}

export async function renderConfirmedPdf(input: RenderConfirmedPdfInput): Promise<Buffer> {
  const { model, metadata } = input

  const pages = paginateProductRows({
    rows: model.products,
    firstPageTop: FIRST_PAGE_TOP,
    laterPageTop: LATER_PAGE_TOP,
    tailHeight: model.commercial.length > 0 ? TAIL_HEIGHT : 0,
  })

  // IMAGES ARE FETCHED BEFORE ANY INK GOES DOWN. pdfkit's drawing calls are
  // synchronous, so an await in the middle of laying out a table is how a row
  // ends up drawn after the page it belonged to was already finished.
  const images = new Map<number, Buffer>()
  if (input.loadImage) {
    const wanted = model.products.filter(p => p.hasImage).map(p => p.row)
    const loaded = await Promise.all(wanted.map(async row => {
      try {
        return [row, await toEmbeddableImage(await input.loadImage!(row))] as const
      } catch {
        // One unreachable picture must not take the document down with it.
        return [row, null] as const
      }
    }))
    for (const [row, buf] of loaded) if (buf) images.set(row, buf)
  }

  // The gallery's pictures are fetched here too, before any ink. A picture that
  // cannot be read is left out (its number is skipped, not renumbered), and a
  // product left with none draws no heading.
  const galleryImages = new Map<string, Buffer>()
  if (input.gallery?.length && input.loadGalleryImage) {
    const paths = [...new Set(input.gallery.flatMap(b => b.pictures.map(p => p.path)))]
    await Promise.all(paths.map(async path => {
      try {
        const buf = await toGalleryImage(await input.loadGalleryImage!(path))
        if (buf) galleryImages.set(path, buf)
      } catch { /* one unreachable picture must not take the document down */ }
    }))
  }
  const galleryPages = paginateGallery(
    (input.gallery ?? [])
      .map(b => ({ ...b, pictures: b.pictures.filter(p => galleryImages.has(p.path)) }))
      .filter(b => b.pictures.length > 0),
  )
  const totalPages = pages.length + galleryPages.length

  const logo = input.logo ? Buffer.from(input.logo) : null

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      // ── EVERY PAGE BREAK IN THIS DOCUMENT IS ONE THE PAGINATOR PLANNED ──
      //
      // autoFirstPage:false stops pdfkit opening a page before the loop below.
      // The BOTTOM MARGIN OF ZERO is the other half, and it is not cosmetic:
      // pdfkit adds a page automatically whenever a text call would cross the
      // bottom margin, and the footer is deliberately drawn in the band a 36pt
      // margin would forbid. With the default margin this produced SIX pages
      // for a two-page plan — three of them blank, each carrying a footer that
      // said "Page 4 of 2".
      //
      // Vertical space is not unmanaged as a result: the paginator reserves
      // PDF_FOOTER_HEIGHT at the foot of every page and places no row inside
      // it. And if pdfkit ever adds a page anyway, the guard below refuses the
      // document rather than shipping one with an unplanned page in it.
      autoFirstPage: false,
      margins: { top: PDF_MARGIN, left: PDF_MARGIN, right: PDF_MARGIN, bottom: 0 },
      info: {
        Title: toPdfText(metadata.title),
        Author: 'Best of Exports',
        Creator: 'BOE Task Management',
        Producer: 'BOE Task Management',
        CreationDate: CLIENT_PDF_DATE,
        ModDate: CLIENT_PDF_DATE,
      },
    })

    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    // THE PLAN IS THE DOCUMENT. Every page must come from an addPage call in the
    // loop below; a page pdfkit decided to add on its own is a page with no
    // planned content and a footer that misreports the total, and it is refused
    // rather than shipped.
    let added = 0
    doc.on('pageAdded', () => { added += 1 })

    try {
      for (const page of pages) {
        doc.addPage({ size: 'A4', margins: { top: PDF_MARGIN, left: PDF_MARGIN, right: PDF_MARGIN, bottom: 0 } })
        if (added !== page.index) {
          throw new Error(`PDF_PAGINATION_DRIFT: expected page ${page.index}, pdfkit is on ${added}`)
        }
        const first = page.index === 1
        let y = first ? drawFirstPageHeader(doc, model, logo) : drawContinuationHeader(doc, model)

        if (page.tableHead) {
          y = drawTableHead(doc, y)
          y = drawProductRows(doc, page, y, images)
        }

        if (isLastContentPage(pages, page)) {
          drawTail(doc, model, y)
        }

        drawFooter(doc, page, totalPages)

        if (added !== page.index) {
          throw new Error(`PDF_PAGINATION_DRIFT: drawing page ${page.index} added ${added - page.index} unplanned page(s)`)
        }
      }
      galleryPages.forEach((gp, n) => {
        const index = pages.length + n + 1
        doc.addPage({ size: 'A4', margins: { top: PDF_MARGIN, left: PDF_MARGIN, right: PDF_MARGIN, bottom: 0 } })
        if (added !== index) throw new Error(`PDF_PAGINATION_DRIFT: expected page ${index}, pdfkit is on ${added}`)
        drawContinuationHeader(doc, model)
        drawGalleryPage(doc, gp, galleryImages, n === 0)
        drawFooter(doc, { index, rows: [], tableHead: false }, totalPages)
        if (added !== index) throw new Error(`PDF_PAGINATION_DRIFT: drawing page ${index} added ${added - index} unplanned page(s)`)
      })
      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

/** The totals go on the last page the plan produced. */
function isLastContentPage(pages: PdfPage[], page: PdfPage): boolean {
  return page.index === pages.length
}

// ── Blocks ────────────────────────────────────────────────────────────────────

type Doc = InstanceType<typeof PDFDocument>

function drawFirstPageHeader(doc: Doc, model: ConfirmedPdfModel, logo: Buffer | null): number {
  doc.rect(0, 0, PDF_PAGE_WIDTH, 3).fillColor(RED).fill()

  let y = 40
  if (logo) {
    try { doc.image(logo, L, y, { height: 44 }) }
    catch { doc.fontSize(20).font('Helvetica-Bold').fillColor(RED).text('BOE', L, y) }
  } else {
    doc.fontSize(20).font('Helvetica-Bold').fillColor(RED).text('BOE', L, y)
  }
  doc.fontSize(6.5).font('Helvetica-Bold').fillColor(RED)
     .text('CRAFTING SPACES. DEFINING EXPERIENCES.', L, y + 52)

  doc.fontSize(18).font('Helvetica-Bold').fillColor(DARK)
     .text(PDF_TITLE, L, y, { width: CONTENT_W, align: 'right' })
  doc.fontSize(7.5).font('Helvetica-Bold').fillColor(LGRAY)
     .text(PDF_ORDER_NUMBER_LABEL.toUpperCase(), L, y + 24, { width: CONTENT_W, align: 'right' })
  doc.fontSize(15).font('Helvetica-Bold').fillColor(RED)
     .text(model.orderNumber, L, y + 34, { width: CONTENT_W, align: 'right' })

  y = 110
  doc.moveTo(L, y).lineTo(R_EDGE, y).strokeColor(BORDER).lineWidth(0.75).stroke()

  y += 12
  doc.fontSize(7).font('Helvetica-Bold').fillColor(LGRAY).text('CLIENT', L, y)
  doc.fontSize(14).font('Helvetica-Bold').fillColor(DARK)
     .text(model.clientName, L, y + 10, { width: CONTENT_W * 0.62 })

  // The two parties, side by side, and the meta column opposite them.
  const partyTop = y + 40
  const colW = CONTENT_W * 0.30
  drawFieldBlock(doc, PDF_BILL_TO_TITLE, model.billTo, L, partyTop, colW)
  drawFieldBlock(doc, PDF_SHIP_TO_TITLE, model.shipTo, L + colW + 14, partyTop, colW)
  drawFieldBlock(doc, '', model.meta, L + 2 * (colW + 14), partyTop, CONTENT_W - 2 * (colW + 14))

  doc.fontSize(9).font('Helvetica-Bold').fillColor(DARK)
     .text(PDF_PRODUCTS_TITLE, L, FIRST_PAGE_TOP - 16)

  return FIRST_PAGE_TOP
}

function drawContinuationHeader(doc: Doc, model: ConfirmedPdfModel): number {
  doc.rect(0, 0, PDF_PAGE_WIDTH, 3).fillColor(RED).fill()
  doc.fontSize(8).font('Helvetica-Bold').fillColor(LGRAY)
     .text(`${PDF_TITLE}  ${model.orderNumber}`, L, 26)
  doc.fontSize(8).font('Helvetica').fillColor(LGRAY)
     .text(model.clientName, L, 26, { width: CONTENT_W, align: 'right' })
  return LATER_PAGE_TOP
}

function drawFieldBlock(doc: Doc, title: string, fields: PdfField[], x: number, y: number, w: number): void {
  let cursor = y
  if (title) {
    doc.fontSize(7).font('Helvetica-Bold').fillColor(LGRAY).text(title.toUpperCase(), x, cursor, { width: w })
    cursor += 11
  }
  if (fields.length === 0) {
    // A block with nothing in it says so once, rather than printing a run of
    // labelled holes.
    doc.fontSize(8).font('Helvetica').fillColor(LGRAY).text('Not provided', x, cursor, { width: w })
    return
  }
  for (const field of fields) {
    doc.fontSize(6.5).font('Helvetica-Bold').fillColor(LGRAY).text(field.label.toUpperCase(), x, cursor, { width: w })
    doc.fontSize(8).font('Helvetica').fillColor(DARK).text(field.value, x, cursor + 8, { width: w })
    cursor += 8 + Math.max(10, doc.heightOfString(field.value, { width: w })) + 4
  }
}

// Column widths, left to right, summing to CONTENT_W.
const COL_W = [34, 46, 104, 26, 68, 62, 82, 46, 55] as const

function drawTableHead(doc: Doc, y: number): number {
  doc.rect(L, y, CONTENT_W, PDF_TABLE_HEAD_HEIGHT).fillColor('#F9FAFB').fill()
  doc.fontSize(6.5).font('Helvetica-Bold').fillColor(LGRAY)
  let x = L
  PDF_PRODUCT_COLUMNS.forEach((label, i) => {
    const right = i >= PDF_PRODUCT_COLUMNS.length - 2
    doc.text(label.toUpperCase(), x + 3, y + 6, { width: COL_W[i] - 6, align: right ? 'right' : 'left' })
    x += COL_W[i]
  })
  doc.moveTo(L, y + PDF_TABLE_HEAD_HEIGHT).lineTo(R_EDGE, y + PDF_TABLE_HEAD_HEIGHT)
     .strokeColor(BORDER).lineWidth(0.75).stroke()
  return y + PDF_TABLE_HEAD_HEIGHT
}

function drawProductRows(doc: Doc, page: PdfPage, top: number, images: Map<number, Buffer>): number {
  let y = top
  for (const row of page.rows) {
    drawProductRow(doc, row, y, images.get(row.row) ?? null)
    y += row.height
    doc.moveTo(L, y).lineTo(R_EDGE, y).strokeColor(BORDER).lineWidth(0.5).stroke()
  }
  return y
}

function drawProductRow(doc: Doc, row: PdfProductRow, y: number, image: Buffer | null): void {
  const cells: { text: string; align: 'left' | 'right' }[] = [
    { text: row.code, align: 'left' },
    { text: '', align: 'left' },                 // the image column
    { text: row.name, align: 'left' },
    { text: row.quantity, align: 'left' },
    { text: row.dimensions, align: 'left' },
    { text: row.material, align: 'left' },
    { text: row.customization, align: 'left' },
    { text: row.rate, align: 'right' },
    { text: row.lineTotal, align: 'right' },
  ]

  let x = L
  cells.forEach((cell, i) => {
    if (i === 1) {
      if (image) {
        try {
          doc.image(image, x + 3, y + 4, {
            fit: [COL_W[1] - 6, Math.min(row.height - 8, 54)],
            align: 'center',
            valign: 'center',
          })
        } catch {
          // An image pdfkit refuses at draw time — a truncated PNG that sniffed
          // correctly — leaves the empty box below rather than an exception.
          drawEmptyImageBox(doc, x, y, row.height)
        }
      } else {
        drawEmptyImageBox(doc, x, y, row.height)
      }
      x += COL_W[1]
      return
    }
    doc.fontSize(7.5).font(i === 8 ? 'Helvetica-Bold' : 'Helvetica')
       .fillColor(i === 8 ? DARK : GRAY)
       .text(cell.text, x + 3, y + 6, {
         width: COL_W[i] - 6,
         align: cell.align,
         // CLIPPED, NOT WRAPPED PAST THE ROW. The paginator reserved this row's
         // height; text allowed to grow past it would run into the next row.
         height: Math.max(10, row.height - 10),
         ellipsis: true,
       })
    x += COL_W[i]
  })
}

function drawEmptyImageBox(doc: Doc, x: number, y: number, height: number): void {
  const size = Math.min(COL_W[1] - 8, height - 10, 44)
  if (size < 8) return
  doc.rect(x + 4, y + 5, size, size).strokeColor(BORDER).lineWidth(0.5).stroke()
}

function drawTail(doc: Doc, model: ConfirmedPdfModel, top: number): void {
  let y = top + 18

  if (model.commercial.length > 0) {
    doc.fontSize(9).font('Helvetica-Bold').fillColor(DARK).text(PDF_COMMERCIAL_TITLE, L, y)
    y += 14

    const boxX = L + CONTENT_W * 0.46
    const boxW = CONTENT_W - (boxX - L)

    for (const row of model.commercial) {
      if (row.groupStart) {
        doc.moveTo(boxX, y - 3).lineTo(R_EDGE, y - 3).strokeColor(BORDER).lineWidth(0.5).stroke()
      }
      doc.fontSize(row.emphasis ? 9.5 : 8).font(row.emphasis ? 'Helvetica-Bold' : 'Helvetica')
         .fillColor(row.emphasis ? DARK : GRAY)
         .text(row.label, boxX, y, { width: boxW * 0.55 })
      doc.fontSize(row.emphasis ? 9.5 : 8).font(row.emphasis ? 'Helvetica-Bold' : 'Helvetica')
         // MISSING IS MUTED, never rendered as a zero somebody could act on.
         .fillColor(row.missing ? LGRAY : (row.emphasis ? DARK : GRAY))
         .text(row.value, boxX + boxW * 0.55, y, { width: boxW * 0.45, align: 'right' })
      y += row.emphasis ? 16 : 12

      // WHO PROVIDES THE FABRIC, directly under the figure it explains.
      //
      // Inside the loop rather than after it, because the sentence and the
      // amount are one fact: a client reading "Fabric cost Rs. 40,000" has
      // to see "Fabric will be provided by client" on the next line, not
      // six lines below the grand total where it reads as an afterthought.
      if (row.key === 'fabric' && model.fabricResponsibility) {
        doc.fontSize(7).font('Helvetica-Oblique').fillColor(GRAY)
           .text(model.fabricResponsibility, boxX, y, { width: boxW })
        y += 11
      }
    }

    // A PI with no fabric row still answers the question, at the foot of the
    // figures. The answer is about the order, not about the line.
    if (model.fabricResponsibility && !model.commercial.some(r => r.key === 'fabric')) {
      doc.fontSize(7).font('Helvetica-Bold').fillColor(LGRAY)
         .text(PDF_FABRIC_LABEL.toUpperCase(), boxX, y)
      doc.fontSize(7.5).font('Helvetica').fillColor(GRAY)
         .text(model.fabricResponsibility, boxX, y + 9, { width: boxW })
      y += 22
    }
  }

  if (model.payment) {
    y += 10
    doc.fontSize(9).font('Helvetica-Bold').fillColor(DARK).text(PDF_PAYMENT_TITLE, L, y)
    y += 13
    for (const field of model.payment) {
      doc.fontSize(6.5).font('Helvetica-Bold').fillColor(LGRAY).text(field.label.toUpperCase(), L, y)
      doc.fontSize(8.5).font('Helvetica').fillColor(DARK).text(field.value, L + 120, y - 1)
      y += 14
    }
  }

  // ── What the quoted prices cover ──
  //
  // After the figures and before the presentation note, because it qualifies
  // every amount above it. Printed verbatim: this is the wording the PI was
  // agreed on, standard or negotiated, and the renderer does not decide
  // between them.
  if (model.commercialTerms) {
    y += 12
    doc.fontSize(7).font('Helvetica-Bold').fillColor(DARK).text(PDF_TERMS_TITLE, L, y)
    y += 11
    doc.fontSize(7.5).font('Helvetica').fillColor(GRAY)
       .text(model.commercialTerms, L, y, { width: CONTENT_W })
    y += doc.heightOfString(model.commercialTerms, { width: CONTENT_W })
  }

  doc.fontSize(6.5).font('Helvetica').fillColor(LGRAY)
     .text(model.currencyNote, L, y + 10, { width: CONTENT_W })
}

function drawGalleryPage(doc: Doc, page: PdfGalleryPage, images: Map<string, Buffer>, first: boolean): void {
  if (first) {
    doc.fontSize(9).font('Helvetica-Bold').fillColor(DARK).text(PDF_GALLERY_TITLE, L, PDF_GALLERY_TOP - 22)
  }
  const gap = 10
  const cellW = (CONTENT_W - gap * (PDF_GALLERY_COLUMNS - 1)) / PDF_GALLERY_COLUMNS
  let y = PDF_GALLERY_TOP
  for (const { block, pictures, continued } of page.placements) {
    doc.fontSize(8).font('Helvetica-Bold').fillColor(DARK)
       .text(`${block.code}  ${block.name}${continued ? '  (continued)' : ''}`, L, y + 4,
         { width: CONTENT_W, height: 12, ellipsis: true, lineBreak: false })
    y += PDF_GALLERY_HEADING_H
    pictures.forEach((pic, n) => {
      const x = L + (n % PDF_GALLERY_COLUMNS) * (cellW + gap)
      const top = y + Math.floor(n / PDF_GALLERY_COLUMNS) * PDF_GALLERY_BAND_H
      doc.rect(x, top, cellW, PDF_GALLERY_IMAGE_H).strokeColor(BORDER).lineWidth(0.5).stroke()
      const img = images.get(pic.path)
      if (img) {
        try {
          doc.image(img, x + 2, top + 2, { fit: [cellW - 4, PDF_GALLERY_IMAGE_H - 4], align: 'center', valign: 'center' })
        } catch { /* a picture pdfkit refuses leaves its empty frame */ }
      }
      doc.fontSize(7).font('Helvetica-Bold').fillColor(DARK)
         .text(`Picture ${pic.number}`, x, top + PDF_GALLERY_IMAGE_H + 4, { width: cellW, lineBreak: false })
      if (pic.note) {
        doc.fontSize(7).font('Helvetica').fillColor(GRAY)
           .text(pic.note, x, top + PDF_GALLERY_IMAGE_H + 14,
             { width: cellW, height: PDF_GALLERY_CAPTION_H - 14, ellipsis: true })
      }
    })
    y += Math.ceil(pictures.length / PDF_GALLERY_COLUMNS) * PDF_GALLERY_BAND_H
  }
}

function drawFooter(doc: Doc, page: PdfPage, total: number): void {
  const y = PDF_PAGE_HEIGHT - PDF_FOOTER_Y_OFFSET
  doc.moveTo(L, y).lineTo(R_EDGE, y).strokeColor(RED).lineWidth(0.75).stroke()
  doc.fontSize(7.5).font('Helvetica').fillColor(GRAY)
     .text('B-7, Trade World, Basni Phase-II, Jodhpur, Rajasthan 342005', L, y + 9,
       { width: CONTENT_W * 0.6 })
  // PAGE NUMBERS, on every page, including the first.
  doc.fontSize(7.5).font('Helvetica').fillColor(GRAY)
     .text(`Page ${page.index} of ${total}`, L, y + 9, { width: CONTENT_W, align: 'right' })
}

const PDF_FOOTER_Y_OFFSET = 44

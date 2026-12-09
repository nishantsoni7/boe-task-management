// ── The customization pictures of a PI, laid out for the PDF ─────────────────
//
// After the product table (and its totals) come pages that show each product's
// customization pictures in a grid, each with its number and its note. Pure:
// the renderer fetches the bytes and draws; this file decides WHAT is shown and
// WHERE it breaks, so the page plan can be tested without pdfkit.

import { PDF_FOOTER_HEIGHT, PDF_PAGE_HEIGHT, toPdfText, type PdfProductRow } from './confirmedPdf'
import type { PersistedItem } from './draftsView'
import { isCanonicalPiImageKey } from './piImageKey'

export const PDF_GALLERY_TITLE = 'Customization pictures'
export const PDF_GALLERY_COLUMNS = 3
/** The most a product can hold (PI_EDIT_MAX_PICTURES); a stored row beyond it is not drawn. */
export const PDF_GALLERY_MAX = 8
export const PDF_GALLERY_IMAGE_H = 118
export const PDF_GALLERY_CAPTION_H = 40
export const PDF_GALLERY_GAP = 12
export const PDF_GALLERY_BAND_H = PDF_GALLERY_IMAGE_H + PDF_GALLERY_CAPTION_H + PDF_GALLERY_GAP
export const PDF_GALLERY_HEADING_H = 22
/** Below the continuation header, leaving room for the section title. */
export const PDF_GALLERY_TOP = 64 + 26
export const PDF_GALLERY_BOTTOM = PDF_PAGE_HEIGHT - PDF_FOOTER_HEIGHT - 6

export type PdfGalleryPicture = { number: number; path: string; note: string }
export type PdfGalleryBlock = { code: string; name: string; pictures: PdfGalleryPicture[] }

type ImageRow = { item_id?: unknown; role?: unknown; position?: unknown; storage_path?: unknown; note?: unknown }

/**
 * One block per product that has customization pictures, in table order.
 * `number` is the picture's place among ALL the product's customization
 * pictures (the Gallery's and the cell notes' count). Only this PI's own
 * canonical key for that line, role and slot is ever offered for reading.
 */
export function customizationGallery(input: {
  items: readonly PersistedItem[]
  products: readonly PdfProductRow[]
  rows: readonly ImageRow[]
  submissionId: string
}): PdfGalleryBlock[] {
  const productByRow = new Map(input.products.map(p => [p.row, p]))
  const byItem = new Map<string, ImageRow[]>()
  for (const r of input.rows) {
    if (r.role !== 'customization' || typeof r.item_id !== 'string') continue
    byItem.set(r.item_id, [...(byItem.get(r.item_id) ?? []), r])
  }
  const blocks: PdfGalleryBlock[] = []
  for (const item of input.items) {
    const product = productByRow.get(item.source_row)
    const stored = (byItem.get(item.id) ?? [])
      .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
      .slice(0, PDF_GALLERY_MAX)
    if (!product || stored.length === 0) continue
    const pictures: PdfGalleryPicture[] = []
    stored.forEach((r, n) => {
      const path = typeof r.storage_path === 'string' ? r.storage_path : ''
      if (!isCanonicalPiImageKey(path, {
        submissionId: input.submissionId, itemId: item.id, role: 'customization', position: Number(r.position),
      })) return
      pictures.push({
        number: n + 1,
        path,
        note: typeof r.note === 'string' ? toPdfText(r.note.trim()) : '',
      })
    })
    if (pictures.length > 0) blocks.push({ code: product.code, name: product.name, pictures })
  }
  return blocks
}

export type PdfGalleryPlacement = { block: PdfGalleryBlock; pictures: PdfGalleryPicture[]; continued: boolean }
export type PdfGalleryPage = { placements: PdfGalleryPlacement[] }

/** Whole bands of pictures only: a band never straddles a page, and a product
 *  that carries on to the next page gets its heading again, marked continued. */
export function paginateGallery(blocks: readonly PdfGalleryBlock[]): PdfGalleryPage[] {
  const pages: PdfGalleryPage[] = []
  let page: PdfGalleryPage = { placements: [] }
  let y = PDF_GALLERY_TOP
  const flush = () => { if (page.placements.length > 0) pages.push(page); page = { placements: [] }; y = PDF_GALLERY_TOP }

  for (const block of blocks) {
    let from = 0
    let continued = false
    while (from < block.pictures.length) {
      if (y + PDF_GALLERY_HEADING_H + PDF_GALLERY_BAND_H > PDF_GALLERY_BOTTOM) flush()
      const room = Math.floor((PDF_GALLERY_BOTTOM - y - PDF_GALLERY_HEADING_H) / PDF_GALLERY_BAND_H)
      const take = Math.min(block.pictures.length - from, room * PDF_GALLERY_COLUMNS)
      page.placements.push({ block, pictures: block.pictures.slice(from, from + take), continued })
      y += PDF_GALLERY_HEADING_H + Math.ceil(take / PDF_GALLERY_COLUMNS) * PDF_GALLERY_BAND_H
      from += take
      continued = true
    }
  }
  flush()
  return pages
}

'use client'

// ── PI products: the Gallery view (owner, 2026-12-09, release 2) ─────────────
//
// The same products as the table, shown by their pictures: for each product the
// photo large, then every customization picture beside it. Pictures open in the
// existing viewer. Nothing here fetches or signs anything: it draws the
// thumbnails the page already holds (PiThumbnailProps), so the two views can
// never disagree about which picture belongs to which product.

import { useEffect, useState } from 'react'
import { ImageIcon, LayoutGrid, Rows3 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import type { PiViewerItem } from '@/lib/pi/previewView'
import type { PiThumbnailProps } from './piPreview'

/** Notes on a PI's customization pictures: per product line, in picture order (null where a picture has none). */
export type PiPictureNotes = ReadonlyMap<string, readonly (string | null)[]>

/**
 * Reads the notes (20271005000000). Quiet by design: on a database without the
 * column, or any failure, there are simply no notes and the labels stay "Customization n".
 */
export function usePictureNotes(submissionId: string | null): PiPictureNotes {
  const [notes, setNotes] = useState<PiPictureNotes>(new Map())
  useEffect(() => {
    if (!submissionId) return
    let live = true
    void createClient().from('order_submission_item_images')
      .select('item_id, note, position').eq('submission_id', submissionId).eq('role', 'customization')
      .order('position', { ascending: true })
      .then(({ data, error }: { data: unknown; error: unknown }) => {
        if (!live || error || !data) return
        const map = new Map<string, (string | null)[]>()
        for (const r of data as { item_id: string; note: string | null }[]) map.set(r.item_id, [...(map.get(r.item_id) ?? []), r.note?.trim() || null])
        setNotes(map)
      })
    return () => { live = false }
  }, [submissionId])
  return notes
}

/** A line's note for picture `index`, only when the notes and the shown pictures agree in number. */
export function noteAt(notes: PiPictureNotes | undefined, itemId: string, index: number, shown: number): string | null {
  const list = notes?.get(itemId)
  return list && list.length === shown ? list[index] ?? null : null
}

/** Puts a picture's note after the product name in the viewer's title line. */
export function noteLabeller(
  products: readonly { id: string; row: number }[],
  items: readonly PiViewerItem[],
  notes: PiPictureNotes,
): (item: PiViewerItem) => PiViewerItem {
  return item => {
    const m = /^customization-\d+-(\d+)$/.exec(item.key)
    const product = m ? products.find(p => p.row === item.row) : undefined
    if (!m || !product) return item
    const shown = items.filter(x => x.row === item.row && x.role === 'customization').length
    const note = noteAt(notes, product.id, Number(m[1]), shown)
    return note ? { ...item, name: `${item.name} · ${note}` } : item
  }
}

export type PiProductsMode = 'list' | 'gallery'

export const PI_GALLERY_NO_PICTURES = 'No customization pictures'

export function PiGalleryToggle({ mode, onChange }: { mode: PiProductsMode; onChange: (mode: PiProductsMode) => void }) {
  return (
    <span className="pi-gal-toggle" role="group" aria-label="How the products are shown">
      <button type="button" aria-pressed={mode === 'list'} onClick={() => onChange('list')}>
        <Rows3 size={14} aria-hidden="true" />List
      </button>
      <button type="button" aria-pressed={mode === 'gallery'} onClick={() => onChange('gallery')}>
        <LayoutGrid size={14} aria-hidden="true" />Gallery
      </button>
    </span>
  )
}

type GalleryProduct = {
  id: string
  row: number
  itemSequence: string | null
  productName: string | null
  quantity: number | null
}

function Tile({ props: { url, label, onOpen, buttonRef }, tag, cover }: { props: PiThumbnailProps; tag: string; cover?: boolean }) {
  if (!url) {
    return <div className={`pi-gal-tile pi-gal-tile--gap${cover ? ' is-cover' : ''}`}>Picture unavailable</div>
  }
  return (
    <button
      type="button"
      className={`pi-gal-tile${cover ? ' is-cover' : ''}`}
      ref={buttonRef}
      onClick={onOpen}
      aria-label={label ?? tag}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" loading="lazy" />
      <span className="pi-gal-tag" title={tag}>{tag}</span>
    </button>
  )
}

export function PiProductGallery({ products, representativeThumbnail, customizationThumbnails, notes }: {
  products: readonly GalleryProduct[]
  notes?: PiPictureNotes
  representativeThumbnail: (row: number) => PiThumbnailProps
  customizationThumbnails: (row: number) => { key: string; props: PiThumbnailProps }[]
}) {
  return (
    <div className="pi-gal">
      {products.map(p => {
        const custom = customizationThumbnails(p.row)
        const title = [p.itemSequence?.trim(), p.productName?.trim()].filter(Boolean).join(' · ') || `Row ${p.row}`
        return (
          <section key={p.id} className="pi-gal-sec" aria-label={title}>
            <div className="pi-gal-head">
              <h4>{title}</h4>
              <span>
                {p.quantity ?? '—'} pc{p.quantity === 1 ? '' : 's'} · {custom.length === 0
                  ? PI_GALLERY_NO_PICTURES.toLowerCase()
                  : `${custom.length} customization picture${custom.length === 1 ? '' : 's'}`}
              </span>
            </div>
            <div className="pi-gal-mos">
              <Tile props={representativeThumbnail(p.row)} tag="Product photo" cover />
              {custom.map((c, i) => (
                <Tile key={c.key} props={c.props} tag={noteAt(notes, p.id, i, custom.length) ?? `Customization ${i + 1}`} />
              ))}
              {custom.length === 0 && (
                <div className="pi-gal-empty"><ImageIcon size={18} aria-hidden="true" />{PI_GALLERY_NO_PICTURES}</div>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

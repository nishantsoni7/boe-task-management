'use client'

// ── PI products: the Gallery view (owner, 2026-12-09, release 2) ─────────────
//
// The same products as the table, shown by their pictures: for each product the
// photo large, then every customization picture beside it. Pictures open in the
// existing viewer. Nothing here fetches or signs anything: it draws the
// thumbnails the page already holds (PiThumbnailProps), so the two views can
// never disagree about which picture belongs to which product.

import { ImageIcon, LayoutGrid, Rows3 } from 'lucide-react'
import type { PiThumbnailProps } from './piPreview'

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
      <span className="pi-gal-tag">{tag}</span>
    </button>
  )
}

export function PiProductGallery({ products, representativeThumbnail, customizationThumbnails }: {
  products: readonly GalleryProduct[]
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
                <Tile key={c.key} props={c.props} tag={`Customization ${i + 1}`} />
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

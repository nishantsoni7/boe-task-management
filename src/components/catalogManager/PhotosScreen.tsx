'use client'

import { useState } from 'react'
import { FRAMES, PRINT_EDGE, PRINT_MIN_DPI, photoIssues } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, type ScreenProps } from './CatalogLayout'
import { ProductDialog } from './ProductDialog'
import { Thumb } from './parts'
import s from './catalogManager.module.css'

export default function PhotosScreen() {
  return <CatalogScreen title="Photos" subtitle="The photo standard and what is still missing" body={Photos} />
}

// The rules a new product's photos follow, and how the app makes every product sit in its frame the same way.
export function Photos({ cat, data }: ScreenProps) {
  const [open, setOpen] = useState<string | null>(null)
  const todo = data.products.filter(p => !p.removed_at && photoIssues(p).length)

  return (
    <>
      <div className={s.block}>
        <div className={form.heading}>How to photograph a new product</div>
        <div className={s.guideCols}>
          <table className={s.guide}>
            <tbody>
              <tr><th scope="row">Shots per product</th><td>Two. <strong>Front</strong>: straight on. <strong>Three-quarter</strong>: the chair turned about 45°.</td></tr>
              <tr><th scope="row">File</th><td>JPG or PNG straight from the camera, at least 4000 × 3000 pixels. No screenshots, no pictures saved from WhatsApp or cut from a PDF: they are too small.</td></tr>
              <tr><th scope="row">Background</th><td>The same plain light-grey backdrop and floor for every product. Nothing else in the picture.</td></tr>
              <tr><th scope="row">Light</th><td>The same soft light from the same side for every product, so every shadow falls the same way.</td></tr>
              <tr><th scope="row">Camera</th><td>Level, at seat height, far enough back that the whole chair is in the picture with clear space on all four sides.</td></tr>
              <tr><th scope="row">Shape</th><td>Upright or sideways both work. The catalogue cuts its own frames out of the photo.</td></tr>
            </tbody>
          </table>
          <div className={s.frameBox}>
            <div className={s.frame} style={{ aspectRatio: `${FRAMES.card.w} / ${FRAMES.card.h}`, cursor: 'default' }} role="img"
              aria-label="A frame with a line near the top, a line near the bottom and a line down the middle" />
            <span>Top of the chair on the upper line,<br />feet on the lower line,<br />centred on the middle line.</span>
          </div>
        </div>
      </div>

      <div className={s.block}>
        <div className={form.heading}>How the app keeps every product alike</div>
        <table className={s.guide}>
          <tbody>
            <tr><th scope="row">Two fixed frames</th><td>Product card, {FRAMES.card.w} × {FRAMES.card.h} on the page (index, family pages, the small view on a highlight page). Highlight page, {FRAMES.tall.w} × {FRAMES.tall.h}: the full-height panel. No photo is ever stretched.</td></tr>
            <tr><th scope="row">Framing</th><td>Open a product, drag its photo and zoom until the chair sits on the three guide lines. Every chair then stands at the same height and size on the page.</td></tr>
            <tr><th scope="row">Stored files</th><td>Each upload is turned into a JPG with its longer side at {PRINT_EDGE} pixels for print and a small copy for lists. The original stays on your computer.</td></tr>
            <tr><th scope="row">Sharpness check</th><td>A photo that gives fewer than {PRINT_MIN_DPI} dots per inch in its frame is flagged here and on the product, before it reaches paper.</td></tr>
            <tr><th scope="row">Text</th><td>Sizes are typed once in inches; centimetres are worked out. An empty detail prints as [BRACKETS] in a draft and is left out of the final catalogue.</td></tr>
            <tr><th scope="row">Pages</th><td>Page numbers, the contents, the visual index and the code index are rebuilt from the Arrange screen every time. Nothing is laid out by hand.</td></tr>
          </tbody>
        </table>
      </div>

      <div className={form.heading}>Photos to fix ({todo.length})</div>
      {!todo.length && <div className={s.note}>Every product has the photos its pages need.</div>}
      {todo.length > 0 && (
        <div className={s.rows}>
          {todo.map(p => (
            <button key={p.id} type="button" className={s.row} onClick={() => setOpen(p.id)}>
              <span />
              <Thumb product={p} url={data.url} />
              <span><span className={s.code}>{p.code}</span><br /><span className={s.name}>{p.name}</span></span>
              <span className={s.badges} style={{ gridColumn: 'span 2' }}>
                {photoIssues(p).map(t => <span key={t} className={`boe-badge boe-badge-waiting ${s.plain}`}>{t}</span>)}
              </span>
            </button>
          ))}
        </div>
      )}

      {open && <ProductDialog cat={cat} data={data} id={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}

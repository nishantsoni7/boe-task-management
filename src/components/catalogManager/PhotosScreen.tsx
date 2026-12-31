'use client'

import { useState, type ReactNode } from 'react'
import { FRAMES, PRINT_EDGE, PRINT_MIN_DPI, mainFrame, photoIssues, type Kind } from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import { CatalogScreen, type ScreenProps } from './CatalogLayout'
import { ProductDialog } from './ProductDialog'
import { Thumb, guideStyle } from './parts'
import s from './catalogManager.module.css'

export default function PhotosScreen() {
  return <CatalogScreen title="Photos" subtitle="The photo standard and what is still missing" body={Photos} />
}

type Rows = [string, ReactNode][]
const FILE = 'JPG or PNG straight from the camera, at least 4000 × 3000 pixels. No screenshots, no pictures saved from WhatsApp or cut from a PDF: they are too small.'
const LIGHT = 'The same soft light from the same side for every product, so every shadow falls the same way.'

// What to photograph, per kind of catalogue: [how to photograph, how the app keeps products alike, the words under the guide frame].
const WORDS: Record<Kind, { shoot: Rows; alike: Rows; lines: string[] }> = {
  chairs: {
    shoot: [
      ['Shots per product', <>Two. <strong>Front</strong>: straight on. <strong>Three-quarter</strong>: the chair turned about 45°.</>],
      ['File', FILE],
      ['Background', 'The same grey cement studio wall and floor for every chair. Nothing else in the picture.'],
      ['Angle', 'The same for every chair: turned by the same amount and facing the same way, so three chairs side by side look like one shoot.'],
      ['Light', LIGHT],
      ['Camera', 'Level, at seat height, far enough back that the whole chair is in the picture with clear space on all four sides.'],
      ['Shape', 'Upright or sideways both work. The catalogue cuts its own frames out of the photo.'],
    ],
    alike: [
      ['Two fixed frames', `Product card, ${FRAMES.card.w} × ${FRAMES.card.h} on a family page, three chairs to a page; smaller in the index. Highlight page, ${FRAMES.tall.w} × ${FRAMES.tall.h}, for each of its two photos. No photo is ever stretched.`],
      ['Framing', 'Open a product, drag its photo and zoom until the chair sits on the three guide lines. Every chair then stands at the same height and size on the page.'],
    ],
    lines: ['Top of the chair on the upper line,', 'feet on the lower line,', 'centred on the middle line.'],
  },
  tables: {
    shoot: [
      ['Shots per product', <>One <strong>main photo</strong> of the whole table. A table made in several sizes can have one more photo for each size.</>],
      ['File', <>{FILE} <strong>Best: a cut-out PNG with a clear background.</strong></>],
      ['Background', 'A cut-out stands on the page with nothing around it; keep its soft floor shadow if you want one. Otherwise the same plain light backdrop for every table.'],
      ['Light', LIGHT],
      ['Camera', 'A little above the top, far enough back that the whole table is in the picture with clear space on all four sides. The same angle for every table.'],
      ['Shape', 'Sideways works best. The app puts every photo on the page colour in the frame\u2019s shape, so nothing is cut off.'],
    ],
    alike: [
      ['One fixed frame', `Table picture, ${FRAMES.wide.w} × ${FRAMES.wide.h} on the table's own page. The same frame, smaller, shows each size, the family pages and the cover. No photo is ever stretched.`],
      ['Framing', 'Open a product, drag its photo and zoom until the table sits on the three guide lines. Every table then stands on the same floor line on the page.'],
    ],
    lines: ['Top of the table on the upper line,', 'feet on the lower line,', 'centred on the middle line.'],
  },
}

// The rules a new product's photos follow, and how the app makes every product sit in its frame the same way.
export function Photos({ cat, data }: ScreenProps) {
  const [open, setOpen] = useState<string | null>(null)
  const kind = data.settings.kind
  const words = WORDS[kind]
  const frame = mainFrame(kind)
  const todo = data.products.filter(p => !p.removed_at && photoIssues(p, kind).length)
  const table = (rows: Rows) => (
    <table className={s.guide}><tbody>{rows.map(([head, text]) => <tr key={head}><th scope="row">{head}</th><td>{text}</td></tr>)}</tbody></table>
  )

  return (
    <>
      <div className={s.block}>
        <div className={form.heading}>How to photograph a new product</div>
        <div className={s.guideCols}>
          {table(words.shoot)}
          <div className={s.frameBox}>
            <div className={s.frame} style={{ aspectRatio: `${FRAMES[frame].w} / ${FRAMES[frame].h}`, cursor: 'default', ...guideStyle(frame), ...(kind === 'tables' && { width: 260 }) }} role="img"
              aria-label="A frame with a line near the top, a line near the bottom and a line down the middle" />
            <span>{words.lines.map((line, i) => <span key={i}>{i > 0 && <br />}{line}</span>)}</span>
          </div>
        </div>
      </div>

      <div className={s.block}>
        <div className={form.heading}>How the app keeps every product alike</div>
        {table([
          ...words.alike,
          ['Stored files', `Each upload is turned into a JPG with its longer side at ${PRINT_EDGE} pixels for print and a small copy for lists. The original stays on your computer.`],
          ['Sharpness check', `A photo that gives fewer than ${PRINT_MIN_DPI} dots per inch in its frame is flagged here and on the product, before it reaches paper.`],
          ['Text', 'Sizes are typed once in inches; centimetres are worked out. An empty detail prints as [BRACKETS] in a draft and is left out of the final catalogue.'],
          ['Pages', `Page numbers, the contents${kind === 'tables' ? '' : ', the visual index'} and the code index are rebuilt from the Arrange screen every time. Nothing is laid out by hand.`],
        ])}
      </div>

      <div className={form.heading}>Photos to fix ({todo.length})</div>
      {!todo.length && <div className={s.note}>Every product has the photos its pages need.</div>}
      {todo.length > 0 && (
        <div className={s.rows}>
          {todo.map(p => (
            <button key={p.id} type="button" className={s.row} onClick={() => setOpen(p.id)}>
              <span />
              <Thumb product={p} url={data.url} frame={frame} />
              <span><span className={s.code}>{p.code}</span><br /><span className={s.name}>{p.name}</span></span>
              <span className={s.badges} style={{ gridColumn: 'span 2' }}>
                {photoIssues(p, kind).map(t => <span key={t} className={`boe-badge boe-badge-waiting ${s.plain}`}>{t}</span>)}
              </span>
            </button>
          ))}
        </div>
      )}

      {open && <ProductDialog cat={cat} data={data} id={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}

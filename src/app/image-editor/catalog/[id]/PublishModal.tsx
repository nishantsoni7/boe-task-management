'use client'

// Hotel Catalog: putting a collection in the client's catalogue. The name and finishes a client reads are typed here once;
// the close-up of each finish is a place chosen on one of the collection's own locked pictures, never a made-up swatch.

import { useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { MAX_NAME, type CatalogCollection } from '@/lib/hotelCatalog/catalog'
import { CROP_H, CROP_W, MAX_CODE, MAX_FINISH_NAME, startingSheet, type CatalogueSheet, type Finish } from '@/lib/hotelCatalog/master'
import { piecesFor } from '@/lib/hotelCatalog/pieces'
import { errorOf } from '../useCatalogSession'
import styles from './collection.module.css'

type LockedPicture = { key: string; label: string; url: string }
type Props = {
  collection: CatalogCollection
  /** The locked pieces, in catalog order. */
  pictures: LockedPicture[]
  /** Room pictures not locked: the king and twin bed stand in for them. */
  missingRooms: number
  base: string
  call: (path: string, init?: RequestInit) => Promise<Response | null>
  onClose: () => void
  onSaved: (collection: CatalogCollection) => void
}

const inside = (v: number, size: number) => Math.min(Math.max(v, 0), 1 - size)

function FinishField({ legend, example, finish, pictures, onChange }: { legend: string; example: string; finish: Finish; pictures: LockedPicture[]; onChange: (f: Finish) => void }) {
  const shown = pictures.find(p => p.key === finish.piece)
  const place = (x: number, y: number) => onChange({ ...finish, x: inside(x, CROP_W), y: inside(y, CROP_H) })
  const STEPS: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }
  return (
    <fieldset className={styles.finish}>
      <legend>{legend}</legend>
      <input className="boe-input" aria-label={`${legend} name`} maxLength={MAX_FINISH_NAME} placeholder={`For example: ${example}. Leave empty to leave it out.`} value={finish.name} onChange={e => onChange({ ...finish, name: e.target.value })} />
      <select className="boe-input" aria-label={`Picture that shows the ${legend.toLowerCase()}`} value={shown?.key ?? ''} onChange={e => onChange({ ...finish, piece: e.target.value || null })}>
        <option value="">No close-up, the name only</option>
        {pictures.map(p => <option key={p.key} value={p.key}>Close-up from: {p.label}</option>)}
      </select>
      {shown && (
        <button
          type="button" aria-label="Place of the close-up. Click the picture, or use the arrow keys."
          onClick={e => { if (e.detail === 0) return; const r = e.currentTarget.getBoundingClientRect(); place((e.clientX - r.left) / r.width - CROP_W / 2, (e.clientY - r.top) / r.height - CROP_H / 2) }}
          onKeyDown={e => { const step = STEPS[e.key]; if (step) { e.preventDefault(); place(finish.x + step[0], finish.y + step[1]) } }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt="" />
          <span style={{ left: `${finish.x * 100}%`, top: `${finish.y * 100}%`, width: `${CROP_W * 100}%`, height: `${CROP_H * 100}%` }} />
        </button>
      )}
    </fieldset>
  )
}

export function PublishModal({ collection, pictures, missingRooms, base, call, onClose, onSaved }: Props) {
  const [sheet, setSheet] = useState<CatalogueSheet>(() => collection.catalogue ?? startingSheet(collection.name, collection.edition, new Set(pictures.map(p => p.key))))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const published = !!collection.publishedAt
  // A piece unlocked since then keeps its code, and its box, so a repeated code can always be put right.
  const coded = piecesFor(collection.edition).filter(p => pictures.some(x => x.key === p.key) || collection.catalogue?.codes?.[p.key])

  const save = async (publish: boolean) => {
    setSaving(true); setError(null)
    try {
      // A close-up whose picture is no longer locked is saved as the name only: the client's copy could not show it.
      const known = (f: Finish) => pictures.some(p => p.key === f.piece) ? f : { ...f, piece: null }
      const res = await call(`${base}/publish`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published: publish, sheet: { ...sheet, wood: known(sheet.wood), fabric: known(sheet.fabric) } }),
      })
      if (!res) return
      if (!res.ok) { setError(await errorOf(res, 'That could not be saved. Please try again.')); return }
      onSaved(((await res.json()) as { collection: CatalogCollection }).collection)
    } catch {
      setError('That could not be saved. Please try again.')
    } finally { setSaving(false) }
  }

  return (
    <FinanceModal title={published ? 'In the catalogue' : 'Publish to the catalogue'} onClose={onClose} width="620px">
      <div className={styles.pdf}>
        <p>
          The {pictures.length} locked piece{pictures.length === 1 ? '' : 's'} go in, each with its size. No prices.
          {missingRooms > 0 && ` ${missingRooms === 2 ? 'The two room pictures are' : 'One room picture is'} not locked, so a picture of the bed is shown there instead.`}
        </p>
        <label>
          Name the client reads
          <input className="boe-input" maxLength={MAX_NAME} value={sheet.title} onChange={e => setSheet({ ...sheet, title: e.target.value })} />
        </label>
        <FinishField legend="Wood finish" example="Walnut veneer" finish={sheet.wood} pictures={pictures} onChange={wood => setSheet({ ...sheet, wood })} />
        <FinishField legend="Fabric" example="Grey upholstery" finish={sheet.fabric} pictures={pictures} onChange={fabric => setSheet({ ...sheet, fabric })} />
        <fieldset className={styles.codes}>
          <legend>Product codes</legend>
          <p>Leave a box empty to print no code. Short codes fit best: under the small pictures only about 10 to 12 letters are shown.</p>
          {coded.map(p => (
            <label key={p.key}>
              {p.label}
              <input className="boe-input" maxLength={MAX_CODE} autoComplete="off" value={sheet.codes?.[p.key] ?? ''} onChange={e => setSheet({ ...sheet, codes: { ...sheet.codes, [p.key]: e.target.value } })} />
            </label>
          ))}
        </fieldset>
        {error && <div className="boe-alert-red" role="alert">{error}</div>}
        <div className={styles.pair}>
          <button className="boe-btn boe-btn-primary" disabled={saving || !sheet.title.trim()} aria-busy={saving} onClick={() => void save(true)}>{saving ? 'Saving...' : published ? 'Save' : 'Publish'}</button>
          {published && <button className="boe-btn boe-btn-ghost" disabled={saving} onClick={() => void save(false)}>Take out of the catalogue</button>}
        </div>
        {published && <p><Link href={`/image-editor/catalog/master?only=${collection.id}`}>Make the PDF of this collection</Link></p>}
      </div>
    </FinanceModal>
  )
}

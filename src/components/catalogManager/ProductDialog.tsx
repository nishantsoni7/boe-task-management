'use client'

import { useState } from 'react'
import {
  SHAPES, cm, newSizeId, photoOf, positionFor, tableSizes, toRow, topText,
  type FrameKey, type Photo, type Product, type Size,
} from '@/lib/catalogManager/catalog'
import form from '@/components/portfolio/portfolio.module.css'
import type { ScreenProps } from './CatalogLayout'
import { addProduct, removePhoto, saveCrop, setPhoto, updateProducts } from './data'
import { FileButton, FrameCrop, Modal, useSave } from './parts'
import s from './catalogManager.module.css'

/** A family's name with its section, for a list of choices. */
export function GroupOptions({ data }: { data: ScreenProps['data'] }) {
  return data.sections.map(sec => (
    <optgroup key={sec.id} label={sec.name}>
      {data.groups.filter(g => g.section_id === sec.id).sort((a, b) => a.position - b.position).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
    </optgroup>
  ))
}

/** A size as it is typed: every number is still text. `toSizes` cleans the list when the form is saved. */
type SizeDraft = { id: string; shape: Size['shape']; w: string; d: string; h: string; seats: string }
const drafts = (sizes: Size[] = []): SizeDraft[] =>
  sizes.map(z => ({ id: z.id, shape: z.shape, w: String(z.w), d: String(z.d), h: z.h ? String(z.h) : '', seats: z.seats ? String(z.seats) : '' }))

/** A table's sizes: one row per size it is made in, and its matching bench, if it has one. */
function SizeRows({ value, onChange }: { value: SizeDraft[]; onChange: (next: SizeDraft[]) => void }) {
  const set = (i: number, patch: Partial<SizeDraft>) => onChange(value.map((row, j) => (j === i ? { ...row, ...patch } : row)))
  const number = (i: number, key: 'w' | 'd' | 'h' | 'seats', label: string, off = false) => (
    <input className="boe-input" type="number" inputMode="decimal" min={0} step={key === 'seats' ? 1 : 0.01} aria-label={`${label}, size ${i + 1}`} placeholder={label}
      value={off ? '' : value[i][key]} disabled={off} onChange={e => set(i, { [key]: e.target.value })} />
  )
  return (
    <div className={s.field}>
      <span>Sizes it is made in (inches). A bench is listed here too.</span>
      <div className={s.pairs}>
        {value.map((row, i) => (
          <div key={row.id} className={s.sizeRow}>
            <select className="boe-input" aria-label={`Shape, size ${i + 1}`} value={row.shape} onChange={e => set(i, { shape: e.target.value as Size['shape'] })}>
              {SHAPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            {number(i, 'w', row.shape === 'round' ? 'Diameter' : 'Width')}
            {/* a round or square top is as deep as it is wide */}
            {number(i, 'd', 'Depth', row.shape === 'round' || row.shape === 'square')}
            {number(i, 'h', 'Height', row.shape !== 'bench')}
            {number(i, 'seats', 'Seats')}
            <button type="button" className="boe-btn boe-btn-text" aria-label={`Remove size ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        <div>
          <button type="button" className="boe-btn boe-btn-secondary" disabled={value.length >= 10}
            onClick={() => onChange([...value, { id: newSizeId(), shape: 'rect', w: '', d: '', h: '', seats: '' }])}>Add size</button>
        </div>
      </div>
    </div>
  )
}

/** Add and change use one dialog. `id` is a product's id, or 'new'. After adding, the dialog stays for the photos. */
export function ProductDialog({ cat, data, id, onOpen, onClose }: ScreenProps & { id: string; onOpen: (id: string) => void; onClose: () => void }) {
  const product = data.products.find(p => p.id === id)
  const tables = data.settings.kind === 'tables'
  const { run, busy, error } = useSave()
  const [problem, setProblem] = useState('')
  const [inches, setInches] = useState<Record<string, string>>({})
  const [sizes, setSizes] = useState(() => drafts(product?.sizes))
  const may = product ? cat.canEdit : cat.canCreate

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const row = toRow(new FormData(e.currentTarget))
    if (!row.code || !row.name) { setProblem('Enter the code and the name.'); return }
    setProblem('')
    if (!product) {
      let added = ''
      if (await run(async () => { added = await addProduct(cat.supabase, data.book.id, row, data.products) })) onOpen(added)
    } else if (await run(async () => {
      await updateProducts(cat.supabase, [product.id], {
        ...row,
        // a product moved to another family goes to its end; in its own family it keeps its place
        ...(row.group_id !== product.group_id && { position: positionFor(data.products, product.id, row.group_id) }),
      })
      // a size that was taken off the list takes its photo with it
      for (const photo of product.catalog_photos) {
        if (photo.role.startsWith('size-') && !row.sizes.some(z => `size-${z.id}` === photo.role)) await removePhoto(cat.supabase, photo)
      }
    })) onClose()
  }

  const size = (name: 'width_in' | 'depth_in' | 'height_in' | 'seat_height_in', label: string) => {
    const typed = inches[name] ?? String(product?.[name] ?? '')
    return (
      <label>{label} (in)
        <input className="boe-input" name={name} type="number" inputMode="decimal" min={0} step="0.01" defaultValue={product?.[name] ?? ''}
          onChange={e => setInches(v => ({ ...v, [name]: e.target.value }))} />
        <span>{Number(typed) > 0 ? `${cm(Number(typed))} cm` : ' '}</span>
      </label>
    )
  }

  return (
    <Modal label={product ? `Change ${product.code}` : 'Add product'} wide onClose={onClose}>
      <form className={form.form} onSubmit={submit} key={product?.id ?? 'new'}>
        <input className={form.title} name="name" aria-label="Product name" placeholder={`Product name, for example ${tables ? 'Kazan' : 'Alina'}`} maxLength={80} required defaultValue={product?.name} disabled={!may} />
        <fieldset disabled={!may} style={{ border: 0, padding: 0, margin: 0, display: 'contents' }}>
          <div className={form.fields}>
            <label>Code<input className="boe-input" name="code" maxLength={40} required placeholder={tables ? 'FB-T-INDUS-027' : 'BOE-CM-083'} defaultValue={product?.code} /></label>
            <label>Family
              <select className="boe-input" name="group_id" defaultValue={product?.group_id ?? ''}>
                <option value="">Not placed (not printed)</option>
                <GroupOptions data={data} />
              </select>
            </label>
            {tables ? <>
              <label>Top<input className="boe-input" name="material" maxLength={160} placeholder="Solid acacia, 40 mm" defaultValue={product?.material} /></label>
              <label>Base<input className="boe-input" name="frame" maxLength={80} placeholder="Mild steel, powder coated" defaultValue={product?.frame} /></label>
              {size('height_in', 'Table height')}
            </> : <>
              <label>Frame<input className="boe-input" name="frame" maxLength={80} placeholder="Mild steel" defaultValue={product?.frame} /></label>
              <label>Material<input className="boe-input" name="material" maxLength={160} placeholder="Rope weave, cushion seat" defaultValue={product?.material} /></label>
            </>}
          </div>
          {tables ? <>
            <input type="hidden" name="sizes" value={JSON.stringify(sizes)} />
            <SizeRows value={sizes} onChange={setSizes} />
          </> : (
            <div className={form.fields}>
              {size('width_in', 'Width')}{size('depth_in', 'Depth')}{size('height_in', 'Height')}{size('seat_height_in', 'Seat height')}
              <label>Weight (kg)<input className="boe-input" name="weight_kg" type="number" inputMode="decimal" min={0} step="0.01" defaultValue={product?.weight_kg ?? ''} /></label>
              <label>Stackable
                <select className="boe-input" name="stackable" defaultValue={product?.stackable == null ? '' : product.stackable ? 'yes' : 'no'}>
                  <option value="">Not filled</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
              </label>
            </div>
          )}
          <div className={form.chips}>
            <label className={form.chip}><input type="checkbox" name="hero" defaultChecked={product?.hero} />★ {tables ? 'A page of its own (a table with more than one size always gets one)' : 'Highlight: a full page of its own'}</label>
            <label className={form.chip}><input type="checkbox" name="hidden" defaultChecked={product ? !product.visible : false} />Hidden: keep it here, leave it out of the catalogue</label>
          </div>
          <label>Description (printed on {tables ? 'its own page' : 'a highlight page'})
            <textarea className="boe-input" name="description" maxLength={600} rows={2} defaultValue={product?.description} />
          </label>
          <label>More specifications ({tables ? 'its own page' : 'highlight page'}), as Label: value; Label: value
            <input className="boe-input" name="extra_spec" maxLength={400} placeholder={tables ? 'Also in: Oak, ash or teak' : 'Arm height: 26 in; Seat depth: 19 in'} defaultValue={product?.extra_spec} />
          </label>
        </fieldset>
        {(problem || error) && <div className={form.error} role="alert">{problem || error}</div>}
        <div className={form.actions}>
          {product && cat.canEdit && (
            <button type="button" className={`boe-btn boe-btn-text ${form.another}`} disabled={busy}
              onClick={async () => {
                if (window.confirm(`Remove ${product.code} from the catalogue? You can restore it from Products, Show: Removed.`)
                  && await run(() => updateProducts(cat.supabase, [product.id], { removed_at: new Date().toISOString() }))) onClose()
              }}>
              Remove from catalogue
            </button>
          )}
          <button type="button" className="boe-btn boe-btn-secondary" onClick={onClose}>{may ? 'Cancel' : 'Close'}</button>
          {may && <button type="submit" className="boe-btn boe-btn-primary" disabled={busy}>{busy ? 'Saving…' : product ? 'Save' : 'Add product, then photos'}</button>}
        </div>
      </form>

      {product && photoBlocks(product, tables).map(block => (
        <PhotoBlock key={block.role} cat={cat} data={data} product={product} photo={photoOf(product, block.role)} {...block} />
      ))}
    </Modal>
  )
}

type Block = { role: Photo['role']; title: string; hint: string; frames: FrameKey[] }

/** The photos a product can have. A table: its main photo, and one for each size when it has more than one. */
function photoBlocks(product: Product, tables: boolean): Block[] {
  if (!tables) return [
    { role: 'front', title: 'Front photo', hint: 'Straight from the front. Used on every page the product appears on.', frames: product.hero ? ['card', 'tall'] : ['card'] },
    { role: 'angle', title: 'Three-quarter photo', hint: 'Turned about 45°. Used on a highlight page and on the cover.', frames: ['card'] },
  ]
  const tops = tableSizes(product)
  return [
    { role: 'front', title: 'Main photo', hint: 'The whole table. Used on every page the table appears on.', frames: ['wide'] },
    ...(tops.length > 1 ? tops : []).map((z): Block => ({
      role: `size-${z.id}`, title: `Photo of the ${topText(z)[0]} size`, hint: 'If you have one. Without it, this size shows the main photo.', frames: ['wide'],
    })),
  ]
}

function PhotoBlock({ cat, data, product, role, photo, title, hint, frames }: ScreenProps & Block & { product: Product; photo?: Photo }) {
  const { run, busy, error } = useSave()
  const may = photo ? cat.canEdit : cat.canCreate || cat.canEdit
  const wide = frames[0] === 'wide'
  return (
    <div className={s.photoBlock}>
      <div className={form.heading}>{title}</div>
      <div className={s.note}>{hint}</div>
      {photo && (
        // a replaced photo is a new file: the frames start again from its middle
        <div className={s.frames} key={photo.path}>
          {frames.map(frame => (
            <FrameCrop key={frame} photo={photo} frame={frame} src={data.url(photo.path)} disabled={!cat.canEdit || busy}
              onSave={crop => run(() => saveCrop(cat.supabase, photo, frame, crop))} />
          ))}
          <div className={s.note} style={{ flex: '1 1 200px' }}>
            Drag the photo and move the slider until the top of the {wide ? 'table' : 'chair'} touches the upper line, its feet stand on the lower line and it is centred on the middle line. It saves by itself.
            <br />Stored at {photo.width} × {photo.height} pixels.
          </div>
        </div>
      )}
      {may && (
        <div className={form.filters} style={{ marginBottom: 0 }}>
          <FileButton label={busy ? 'Working…' : photo ? 'Replace photo' : 'Add photo'} disabled={busy} onFile={file => run(() => setPhoto(cat.supabase, product, role, file, wide))} />
          {photo && cat.canEdit && (
            <button type="button" className="boe-btn boe-btn-text" disabled={busy}
              onClick={() => { if (window.confirm(`Remove the ${title.toLowerCase()} of ${product.code}? This cannot be undone.`)) run(() => removePhoto(cat.supabase, photo)) }}>
              Remove photo
            </button>
          )}
        </div>
      )}
      {error && <div className={form.error} role="alert">{error}</div>}
    </div>
  )
}

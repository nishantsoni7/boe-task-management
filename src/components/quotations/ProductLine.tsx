'use client'

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, ClipboardPaste, Copy, Eye, ImagePlus, Lock, Maximize2, Palette, Paperclip, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import { formatINR } from '@/lib/currency'
import type { PriceHint } from '@/lib/quotations/api'
import { sizeInInches, sizeToInches, type ChoiceKey, type DimensionUnit, type LineRef, type QuoteArea, type QuoteLine } from '@/lib/quotations/math'
import type { ModelSuggestion } from '@/lib/pricing/model'
import type { Facts } from '@/lib/pricing/photoFacts'
import { PriceHintLine } from './PricingDesk'
import { TaughtPrice, type DiffersReport } from '@/components/pricing/training/TaughtPrice'
import { taughtNow, type Library } from '@/lib/pricing/training/match'
import type { ReworkAnswer } from '@/lib/pricing/training/api'
import { withUsedTag } from '@/lib/pricing/echo'
import { Pic } from './Pic'
import { ChoicesPanel, ChoicesSummary } from './ChoicesPanel'
import { copyPicture, forgetPicture, pointAtPicture, useCopiedPicture, type PictureTarget } from './pictureClipboard'
import { NEW_AREA, type RowActions } from './rowActions'
import { AddFiles, FileCards, TeamOnly, useUploads } from './Files'
import { MAX_LINE_FILES, type QuoteFile } from '@/lib/quotations/files'
import s from './quotations.module.css'

/**
 * One product on the builder (version 2, owner approved the mockup 25 Nov 2026; the three columns and the 5 / 7 split of the boxes are the
 * owner's of 13 and 15 Nov 2026). PICTURE: a 152 px tile with the product's number, the zoom, and ONE row of icons where Improve stands out
 * (Replace, Remove beside it). BOXES: Product and Dimensions, Material and Remarks / customization (which says the client reads it); the
 * boxes grow with their text. NUMBERS: Quantity × Price before GST on the boxes' top line, the price help for the pricing desk, then the
 * line total with its sum written out, and Optional. A STRIP under the boxes: Internal note, Client choices (what was chosen, without opening),
 * and the tools (move, duplicate, remove). GST is not here: a quotation has one GST rate, in the totals.
 * There is no Finish box (owner, 13 Nov 2026). `finish` stays in the line's data, stored and re-sent on every save, because the database rewrites
 * the lines and a missing key would wipe it; words typed into Material and Remarks still reach the price model.
 */
export const REF_LABEL: Record<LineRef['kind'], string> = { swatch: 'Swatch', drawing: 'Drawing', reference: 'Reference' }

/** 13500 → "13,500" (Indian grouping); the box shows the plain digits while it is being typed in. */
const grouped = (n: number | null) => (n === null ? '' : n.toLocaleString('en-IN'))

export function LineRow({ l, n, area, unit, editable, qty, total, first, last, url, choicesOpen, onChoicesOpen, onCopyChoice, onChange, onUpload, onUploadSwatch, onImprove, onView, hint, model, feedbackCtx, taught, onTeach, onEditTaught, onRemove, onMove, onDuplicate, areas, onMoveToArea, onAddFile, onOpenFile }: {
  l: QuoteLine; n: number; area: QuoteArea | null; unit: DimensionUnit; editable: boolean; qty: number; total: number; first: boolean; last: boolean
  url: (p: string) => string
  /** Whether the Client choices are open; the builder holds it, so its Client choices bar can open or close them all (25 Nov 2026). */
  choicesOpen: boolean; onChoicesOpen: (open: boolean) => void; onCopyChoice?: (key: ChoiceKey) => void
  onChange: (p: Partial<QuoteLine>) => void; onUpload: (f: File | undefined) => void; onUploadSwatch?: (f: File) => Promise<string>; onImprove: () => void; onView: () => void
  hint?: PriceHint; model?: ModelSuggestion | null
  /** Submitted training cases to pick from (Pricing > Training), and where their photos are. */
  taught?: { library: Library; photo: (path: string) => string; differs?: (r: DiffersReport, line: { name: string; size: string | null; material: string | null; finish: string | null; qty: number }) => void
    /** Each picked case worked out for its line by the server (phase 2), by line key. */
    reworked?: Map<string, ReworkAnswer> }
  /** Who and what the price feedback is about; given by the builder, which knows the quotation. */
  feedbackCtx?: { clientType: string | null; quotationId: string | null; isDesk: boolean; facts?: Partial<Facts> | null }
  /** "Teach my price": opens the Teach panel for this line (28 Nov 2026); given only to people who may teach, on a quotation that can be edited. */
  onTeach?: (note: string) => void
  /** "Edit" on the Taught price: opens the picked case in the same panel (6 Dec 2026); for the same people as Teach. */
  onEditTaught?: (caseId: string) => void
  onRemove: () => void; onMove: (d: -1 | 1) => void; onDuplicate: () => void
  /** Files on the product (23 Dec 2026). No `onOpenFile` = the database has no files yet, and nothing about them shows. */
  onAddFile?: (f: File) => Promise<void>; onOpenFile?: (f: QuoteFile) => void
  /** The quotation's areas, for the Area picker (owner, 9 Dec 2026); shown only when there is at least one area and a handler. */
  areas?: readonly QuoteArea[]; onMoveToArea?: (target: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const files = l.files ?? []
  const uploads = useUploads(files.length, MAX_LINE_FILES, async f => { await onAddFile?.(f) })
  const [removedFile, setRemovedFile] = useState<QuoteFile | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [priceFocus, setPriceFocus] = useState(false)
  const inches = unit === 'in' ? sizeInInches(l.size_text) : null
  const perUnit = l.qty_mode === 'per_unit' && !!area
  const label = l.name.trim() || 'this product'
  // Copy and paste the picture with the keyboard (owner, 18 Nov 2026; pictureClipboard.ts): point at it and press Ctrl+C / Ctrl+V.
  const [flash, setFlash] = useState('')
  const live = useRef({ path: l.image_path, editable, onChange, onUpload })
  useEffect(() => { live.current = { path: l.image_path, editable, onChange, onUpload } })
  const target = useMemo<PictureTarget>(() => ({
    get path() { return live.current.path },
    get editable() { return live.current.editable },
    set: path => live.current.onChange({ image_path: path }),
    upload: file => live.current.onUpload(file),
    flash: text => setFlash(text),
  }), [])
  useEffect(() => () => forgetPicture(target), [target])
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(''), 2500); return () => clearTimeout(t) }, [flash])
  // The same with buttons (owner, 7 Dec 2026): Copy under a picture; Paste on every other product once a picture is copied.
  const copied = useCopiedPicture()
  const canPaste = editable && !!copied && copied !== l.image_path
  const note = l.internal_note.trim()
  const pcs = `${qty.toLocaleString('en-IN')} ${qty === 1 ? 'piece' : 'pieces'}`

  return (
    <div className={`${s.pl} ${uploads.over ? s.fileOver : ''}`} id={`line-${l.key}`} {...(onOpenFile && editable ? uploads.drop : {})}>
      <div className={s.plPic} onMouseEnter={() => pointAtPicture(target)} onMouseLeave={() => pointAtPicture(null)} onFocus={() => pointAtPicture(target)}
        onBlur={e => { if (!e.currentTarget.matches(':hover')) pointAtPicture(null) }}
        title={editable ? 'Point here and press Ctrl+C to copy this picture, or Ctrl+V to paste one' : l.image_path ? 'Point here and press Ctrl+C to copy this picture' : undefined}>
        {l.image_path
          ? (
            <button type="button" className={s.plPicBtn} onClick={onView} aria-label={`View the picture of ${label}`}>
              <Pic className={s.plPicImg} src={url(l.image_path)} alt="" lazy />
              <span className={s.plNo} aria-hidden>{n}</span>
              <span className={s.plZoom}><Maximize2 size={14} aria-hidden /></span>
            </button>
          )
          : (
            <button type="button" className={s.plPicEmpty} onClick={() => fileRef.current?.click()} disabled={!editable} aria-label={`Add a picture for ${label}`}>
              <span className={s.plNo} aria-hidden>{n}</span>
              <ImagePlus size={22} aria-hidden /><span>Add picture</span>{editable && <span className={s.small} style={{ fontWeight: 400 }}>or paste (Ctrl+V)</span>}
            </button>
          )}
        {flash && <span className={`${s.small} ${s.muted}`} role="status">{flash}</span>}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { onUpload(e.target.files?.[0]); e.target.value = '' }} />
        {editable && l.image_path && (
          <div className={s.plActs} role="group" aria-label="Picture">
            <button type="button" className={`${s.plAct} ${s.plActMain}`} onClick={onImprove} title="Improve picture" aria-label="Improve picture"><Sparkles size={17} aria-hidden /></button>
            <button type="button" className={s.plAct} onClick={() => fileRef.current?.click()} title="Replace picture" aria-label="Replace picture"><RefreshCw size={16} aria-hidden /></button>
            <button type="button" className={`${s.plAct} ${s.plActRm}`} onClick={() => onChange({ image_path: null })} title="Remove picture" aria-label="Remove picture"><Trash2 size={16} aria-hidden /></button>
          </div>
        )}
        {editable && (l.image_path || canPaste) && (
          <div className={s.plCopyRow} role="group" aria-label="Copy or paste the picture">
            {l.image_path && (
              <button type="button" className={s.plCopyBtn} title="Copy this picture, then press Paste on another product"
                onClick={() => { copyPicture(l.image_path!); setFlash('Picture copied. Press Paste on another product.') }}>
                <Copy size={14} aria-hidden />{canPaste ? 'Copy' : 'Copy picture'}
              </button>
            )}
            {canPaste && (
              <button type="button" className={s.plCopyBtn} title="Use the copied picture for this product"
                onClick={() => { onChange({ image_path: copied }); setFlash('Picture pasted.') }}>
                <ClipboardPaste size={14} aria-hidden />{l.image_path ? 'Paste' : 'Paste picture'}
              </button>
            )}
          </div>
        )}
        {!!l.references?.length && (
          // The client's swatch, drawing or other reference, kept from the file (internal: never on the client's copy).
          <div className={s.plRefs} aria-label="Other pictures from the client's file">
            {l.references.map((r, i) => (
              <span key={r.path} className={s.plRef} title={[REF_LABEL[r.kind], r.note].filter(Boolean).join(': ')}>
                <a href={url(r.path)} target="_blank" rel="noreferrer"><Pic className={s.plRefImg} src={url(r.path)} alt={REF_LABEL[r.kind]} lazy /></a>
                <span className={s.plRefKind}>{REF_LABEL[r.kind]}</span>
                {editable && <button type="button" className={s.plRefRm} aria-label={`Remove this ${REF_LABEL[r.kind].toLowerCase()}`} onClick={() => onChange({ references: l.references!.filter((_, j) => j !== i) })}>×</button>}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className={s.plMid}>
        <label className={`${s.field} ${s.c5}`}><span>Product</span><input aria-label="Product name" className={`${s.input} ${s.plName}`} placeholder="Product name, e.g. Bed" value={l.name} onChange={e => onChange({ name: e.target.value })} disabled={!editable} /></label>
        <label className={`${s.field} ${s.c7}`}><span>Dimensions</span>
          <span className={s.unitWrap}><input aria-label="Dimensions" className={s.input} placeholder="e.g. 83 × 68 × 18" value={l.size_text} onChange={e => onChange({ size_text: e.target.value })} onBlur={() => { const inch = unit === 'in' ? sizeToInches(l.size_text) : null; if (inch) onChange({ size_text: inch }) }} disabled={!editable} /><span className={s.unitTag} aria-hidden>{unit}</span></span>
          {inches && <span className={`${s.small} ${s.muted} ${s.num}`}>= {inches.join(' × ')} in</span>}
        </label>
        <label className={`${s.field} ${s.c5} ${s.grow}`}><span>Material</span><textarea aria-label="Material" className={`${s.input} ${s.t3}`} rows={3} maxLength={120} placeholder="e.g. Ash wood" value={l.material} onChange={e => onChange({ material: e.target.value })} disabled={!editable} /></label>
        <label className={`${s.field} ${s.c7} ${s.grow}`}><span className={s.labRow}>Remarks / customization<span className={s.clientTag} title="The client reads this"><Eye size={13} aria-hidden /><span className={s.clientTagText}>The client reads this</span></span></span>
          <textarea aria-label="Remarks / customization" className={`${s.input} ${s.t3}`} rows={3} maxLength={1600} placeholder="What the client reads under the product" value={l.spec} onChange={e => onChange({ spec: e.target.value })} disabled={!editable} /></label>
      </div>

      <div className={s.plRight}>
        <div className={s.qp}>
          <div className={s.field}><span>Quantity</span>
            <div className={s.qtyBox}>
              <input aria-label={perUnit ? `Quantity per ${area!.unit_label.replace(/s$/, '')}` : 'Quantity'} className={s.qtyIn} type="number" min={0} step="any" value={l.qty ?? ''} onChange={e => onChange({ qty: e.target.value === '' ? null : Number(e.target.value) })} disabled={!editable} />
              {area ? (
                <select aria-label="Quantity is" className={s.qtySel} value={l.qty_mode} onChange={e => onChange({ qty_mode: e.target.value as QuoteLine['qty_mode'] })} disabled={!editable}>
                  <option value="per_unit">per {area.unit_label.replace(/s$/, '')}</option>
                  <option value="fixed">in total</option>
                </select>
              ) : <span className={s.qtyUnit}>{l.qty === 1 ? 'pc' : 'pcs'}</span>}
            </div>
          </div>
          <span className={s.times} aria-hidden>×</span>
          <label className={s.field}><span>Price before GST</span>
            <span className={s.rupeeBox}><span className={s.rs} aria-hidden>₹</span>
              <input aria-label="Unit price (₹, before GST)" className={s.rupeeIn} type="text" inputMode="numeric" placeholder="Price"
                value={priceFocus ? (l.unit_price ?? '') : grouped(l.unit_price)} onFocus={() => setPriceFocus(true)} onBlur={() => setPriceFocus(false)}
                onChange={e => { const d = e.target.value.replace(/[^\d]/g, ''); onChange({ unit_price: d === '' ? null : Math.max(0, Math.round(Number(d))) }) }} disabled={!editable} />
            </span>
          </label>
        </div>
        <div className={s.helpBox}>
          {taught && <TaughtPrice library={taught.library} photo={taught.photo} line={l} note={l.internal_note} price={l.unit_price} qty={qty} editable={editable} rework={taught.reworked?.get(l.key)}
            onNote={n => onChange({ internal_note: n })} onUse={p => onChange({ unit_price: Math.round(p) })} onEdit={onEditTaught}
            onDiffers={taught.differs && (r => taught.differs!(r, { name: l.name, size: l.size_text, material: l.material, finish: [l.finish, l.spec].filter(Boolean).join(' ') || null, qty }))} />}
          {/* The echo guard (20270824000000): a price set by Use is tagged, and learning leaves it out until somebody changes it. */}
          <PriceHintLine hint={hint} model={model} price={l.unit_price} editable={editable} onUse={p => onChange({ unit_price: Math.round(p), internal_note: withUsedTag(l.internal_note, Math.round(p)) })}
            feedback={feedbackCtx && { line: { name: l.name, size: l.size_text, material: l.material, finish: [l.finish, l.spec].filter(Boolean).join(' ') || null, qty }, ...feedbackCtx, imagePath: l.image_path, price: l.unit_price,
              taught: taught ? taughtNow(taught.library, l, l.internal_note, taught.reworked?.get(l.key)) : null, onTeach }}
            note={l.internal_note} onAsked={n => onChange({ internal_note: n })} />
        </div>
        <div className={`${s.plFoot} ${l.is_optional ? s.plFootOpt : ''}`}>
          <span className={s.plTotK}>Line total</span>
          {l.unit_price === null
            ? <span className={`${s.chip} ${s.chWait}`}>No price yet</span>
            : <span className={s.plTotal}>{formatINR(total)}</span>}
          <span className={`${s.plPieces} ${s.small} ${s.muted}`}>{l.is_optional ? 'Optional · not in the total' : l.unit_price === null ? pcs : `${pcs} × ${formatINR(l.unit_price)}`}</span>
        </div>
        <label className={s.optLab}><input type="checkbox" checked={l.is_optional} onChange={e => onChange({ is_optional: e.target.checked })} disabled={!editable} /> Optional <span className={`${s.small} ${s.muted}`}>leave out of the total</span></label>
      </div>

      <div className={s.plStrip}>
        {onOpenFile && (editable || files.length > 0) && (
          <div className={s.plFiles} role="group" aria-label={`Drawings and files of ${label}`}>
            <div className={s.docsHead}>
              {files.length > 0 && <b className={s.plFilesTitle}><Paperclip size={14} aria-hidden /> Drawings and files ({files.length})</b>}
              {files.length > 0 && <TeamOnly />}
              {editable && <AddFiles label="Attach drawing or file" onPick={uploads.take} />}
              {editable && files.length === 0 && <span className={`${s.small} ${s.muted} ${s.hideOnPhone}`}>or drop it anywhere on this product</span>}
            </div>
            <FileCards files={files} editable={editable} uploads={uploads} onOpen={onOpenFile}
              onRemove={f => { onChange({ files: files.filter(x => x.path !== f.path) }); setRemovedFile(f) }}
              removed={removedFile} onUndo={() => { onChange({ files: [...files, removedFile!] }); setRemovedFile(null) }} />
          </div>
        )}
        <button type="button" className={s.stripBtn} aria-expanded={noteOpen} onClick={() => setNoteOpen(v => !v)}>
          <Lock size={15} aria-hidden /> Internal note{note && <span className={s.stripSum}>{note}</span>}
        </button>
        <button type="button" className={s.stripBtn} aria-expanded={choicesOpen} onClick={() => onChoicesOpen(!choicesOpen)}>
          <Palette size={15} aria-hidden /> Client choices <ChoicesSummary choices={l.choices} />{choicesOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
        </button>
        {editable && (
          <div className={s.plTools} role="group" aria-label="Product tools">
            {onMoveToArea && areas && areas.length > 0 && (
              <select aria-label="Area" title="Move to another area" className={s.plAreaSel} value={area?.key ?? ''} onChange={e => onMoveToArea(e.target.value)}>
                {areas.map((a, i) => <option key={a.key} value={a.key}>{a.name.trim() || `Area ${i + 1}`}</option>)}
                <option value="">Not in an area</option>
                <option value={NEW_AREA}>New area…</option>
              </select>
            )}
            <button className={s.iconBtn} onClick={() => onMove(-1)} disabled={first} aria-label="Move up" title="Move up"><ArrowUp size={16} /></button>
            <button className={s.iconBtn} onClick={() => onMove(1)} disabled={last} aria-label="Move down" title="Move down"><ArrowDown size={16} /></button>
            <button className={s.iconBtn} onClick={onDuplicate} aria-label="Duplicate" title="Duplicate"><Copy size={16} /></button>
            <button className={`${s.iconBtn} ${s.iconDanger}`} onClick={onRemove} aria-label="Remove product" title="Remove product"><Trash2 size={16} /></button>
          </div>
        )}
      </div>

      {(noteOpen || choicesOpen) && (
        <div className={s.plOpens}>
          {noteOpen && (
            <label className={s.field}><span className={s.labRow}><span className={s.labIcon}><Lock size={13} aria-hidden /> Internal note</span><span className={`${s.small} ${s.muted}`}>Only your team sees this. It is never shown to the client.</span></span>
              <input aria-label="Internal note" className={s.input} maxLength={1000} value={l.internal_note} onChange={e => onChange({ internal_note: e.target.value })} disabled={!editable} autoFocus /></label>
          )}
          {choicesOpen && (
            <ChoicesPanel choices={l.choices} editable={editable} url={url} onChange={choices => onChange({ choices })} onUpload={onUploadSwatch ?? (() => Promise.reject(new Error("Pictures cannot be added here")))} onCopy={onCopyChoice}
              forWhat={[l.name.trim() || 'this product', area?.name?.trim()].filter(Boolean).join(' · ')}
              onPickFabric={(choices, rate) => onChange({ choices, costing: { ...l.costing, fabric: { ...l.costing?.fabric, rate } } })}
              pieces={qty} metres={l.costing?.fabric?.metres} />
          )}
        </div>
      )}
    </div>
  )
}

type LineRowProps = Parameters<typeof LineRow>[0]
type RowProps = Omit<LineRowProps, 'onChange' | 'onUpload' | 'onAddFile' | 'onImprove' | 'onView' | 'onRemove' | 'onMove' | 'onDuplicate' | 'onMoveToArea' | 'onChoicesOpen' | 'onCopyChoice' | 'onTeach' | 'onEditTaught'>
  & { actions: RowActions; canCopyChoice: boolean; canTeach: boolean }
// The builder rebuilds these three on every keystroke with the same values (a new price suggestion object, a new feedback object,
// a new hint), so they are compared by what they hold; every other prop by identity.
const BY_VALUE: ReadonlySet<string> = new Set(['model', 'hint', 'feedbackCtx'])
/** True when nothing this row shows or calls has changed. */
export function sameRow(a: RowProps, b: RowProps): boolean {
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (Object.is(x[k], y[k])) continue
    if (BY_VALUE.has(k) && JSON.stringify(x[k]) === JSON.stringify(y[k])) continue
    return false
  }
  return true
}
function Row({ actions, canCopyChoice, canTeach, ...rest }: RowProps) {
  const key = rest.l.key
  const fns = useMemo(() => ({
    onChange: (patch: Partial<QuoteLine>) => actions.change(key, patch),
    onUpload: (file: File | undefined) => actions.upload(key, file),
    onAddFile: (file: File) => actions.addFile(key, file),
    onImprove: () => actions.improve(key),
    onView: () => actions.view(key),
    onRemove: () => actions.remove(key),
    onMove: (dir: -1 | 1) => actions.move(key, dir),
    onDuplicate: () => actions.duplicate(key),
    onMoveToArea: (target: string) => actions.moveToArea(key, target),
    onChoicesOpen: (open: boolean) => actions.choicesOpen(key, open),
    // Copy to… only where there is another product, Teach only for people who may teach: undefined hides the button, as before.
    onCopyChoice: canCopyChoice ? (choice: ChoiceKey) => actions.copyChoice(key, choice) : undefined,
    onTeach: canTeach ? (note: string) => actions.teach(key, note) : undefined,
    onEditTaught: canTeach ? (caseId: string) => actions.editTaught(key, caseId) : undefined,
  }), [actions, key, canCopyChoice, canTeach])
  return <LineRow {...rest} {...fns} />
}
/**
 * One product row that is drawn again only when something it shows changed: typing in one product no longer redraws all of them
 * (20 Nov 2026, #963, never reached main; measured 9.5 / 14.7 / 17.2 ms against 1 to 2 ms per keystroke at 6 / 12 / 24 products, in
 * jsdom). `actions` must be the one object from `useRowActions`, which never changes; the row makes its own handlers from it and its key.
 */
export const ProductRow = memo(Row, sameRow)

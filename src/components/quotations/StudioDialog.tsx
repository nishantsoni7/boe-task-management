'use client'

// Improve picture (phase 4): Clean up or Change it through /api/quotations/picture (one paid request per press),
// or Crop & rotate here on the device (free; the area is drawn with the mouse since 18 Nov 2026, CropBox).
// Layout (owner, 6 Dec 2026, "very unprofessional"): the picture on the left, the tool and its one button on the right,
// so the button never falls below the screen. Every picture made in this sitting is kept as a version (Original, 1, 2…);
// clicking one compares it with the original, "Make these changes" starts from the selected one, and "Use this picture"
// saves the selected one. Nothing changes on the quotation until then (and then the builder's Save).
// The line's own details (name, size, material) go with every request as a guide to proportions (owner, 23 Nov 2026);
// they show folded on one line with Edit. An optional reference picture is only sent for a change: Clean up redraws the
// same design and takes no reference.

import { useEffect, useRef, useState } from 'react'
import { Check, ImagePlus, RotateCcw, RotateCw, Sparkles, Wand2, Crop } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { shrinkPhoto } from '@/lib/exhibitionLeads/scanClient'
import { uploadPicture } from '@/lib/quotations/api'
import { MAX_DETAILS, MAX_INSTRUCTION } from '@/lib/quotations/pictureStudio'
import { Pic } from './Pic'
import { CropBox, WHOLE, renderCrop, type Box } from './CropBox'
import s from './quotations.module.css'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import { CreditNote } from '@/components/imageCredits/CreditNote'
import { tableChoices, tableInstruction, type TableSize } from '@/lib/quotations/tableResize'

type Supabase = ReturnType<typeof createClient>
type Tab = 'clean' | 'change' | 'crop'

const CHANGE_IDEAS = ['Walnut finish', 'Lighter wood', 'Black metal', 'Add arms']
const REFINE_IDEAS = ['Show more of the side', 'Lighter wood', 'Softer shadow']
const addIdea = (text: string, idea: string) => (text.trim() ? `${text.trim().replace(/[,.]$/, '')}, ${idea.toLowerCase()}` : idea).slice(0, MAX_INSTRUCTION)

const blobToDataUrl = (b: Blob) => new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsDataURL(b) })

export function StudioDialog({ supabase, userId, path, url, name, details: lineDetails, table, wants, swatch, onClose, onUse }: {
  supabase: Supabase; userId: string; path: string; url: (p: string) => string
  /** The product line's name, shown beside the title. */
  name?: string
  /** The product line's name, size and material, worded for the picture maker (lineDetails): the box starts with it. */
  details?: string
  /** The line's table size, when it is a table: it offers Resize table, bigger or smaller (above 36 in long, one or two bases). */
  table?: TableSize | null
  /** What the client wants different from this reference picture (read from the client's file): opens "Change it" filled in. */
  wants?: string
  /** The client's swatch for it (a stored path), used as the reference picture. */
  swatch?: string
  onClose: () => void; onUse: (newPath: string) => void
}) {
  const [tab, setTab] = useState<Tab>(wants ? 'change' : 'clean')
  const [instruction, setInstruction] = useState(wants?.slice(0, MAX_INSTRUCTION) ?? '')
  const [reference, setReference] = useState<string | null>(null)
  const [details, setDetails] = useState(lineDetails ?? '')
  const [editDetails, setEditDetails] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // `url` is a new arrow on every render: depend on the address string, never the function, or this runs forever.
  const swatchUrl = swatch ? url(swatch) : null
  useEffect(() => {
    if (!swatchUrl) return
    let gone = false
    void fetch(swatchUrl).then(r => r.blob()).then(shrinkPhoto).then(blobToDataUrl).then(d => { if (!gone) setReference(d) }).catch(() => {})
    return () => { gone = true }
  }, [swatchUrl])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // Every picture made in this sitting, oldest first, and which one is selected (-1 = the original).
  const [versions, setVersions] = useState<string[]>([])
  const [selected, setSelected] = useState(-1)
  const result = selected >= 0 ? versions[selected] : null
  const [newOnly, setNewOnly] = useState(false)
  const [turns, setTurns] = useState(0)
  const [box, setBox] = useState<Box>(WHOLE)
  const [refine, setRefine] = useState('')

  // Crop & rotate: load the picture once, then draw it as it will be saved on every change.
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const src = url(path) // a string, so the effect below runs once per picture, not once per render
  useEffect(() => {
    if (tab !== 'crop') return
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload = () => setImg(i)
    i.src = src
  }, [tab, src])

  // One press at a time (busy), so `versions` from the press's render is still current when it lands.
  const add = (p: string) => { setSelected(versions.length); setVersions([...versions, p]); setNewOnly(false) }
  const run = async (again?: string) => {
    setBusy(true); setErr('')
    try {
      if (tab === 'crop' && again === undefined) {
        if (!img) throw new Error('The picture has not loaded yet.')
        const c = renderCrop(img, turns, box)
        const blob = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', 0.92))
        if (!blob) throw new Error('The picture could not be prepared.')
        add(await uploadPicture(supabase, userId, blob))
        return
      }
      const res = await fetch('/api/quotations/picture', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // Again: the selected version is the starting point, changed by what was asked; otherwise the product's own picture.
        body: JSON.stringify(again !== undefined && result
          ? { sourcePath: result, mode: 'change', instruction: again, reference, details }
          : { sourcePath: path, mode: tab, instruction, reference: tab === 'change' ? reference : null, details }),
      })
      const json = await res.json().catch(() => null) as { ok: boolean; path?: string; error?: string } | null
      if (!json?.ok || !json.path) throw new Error(json?.error ?? 'The picture could not be made. Try again.')
      if (again !== undefined) setRefine('')
      add(json.path)
    } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.') } finally { setBusy(false) }
  }
  const pickReference = async (f: File | undefined) => {
    if (!f) return
    try { setReference(await blobToDataUrl(await shrinkPhoto(f))) } catch { setErr('That reference picture could not be read.') }
  }

  const referenceBox = (note: string) => (
    <div className={s.studioRefTile} data-reference>
      {reference ? <Pic src={reference} alt="Reference picture" className={s.studioRef} /> : <span className={s.studioRefEmpty}><ImagePlus size={18} aria-hidden /></span>}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { void pickReference(e.target.files?.[0]); e.target.value = '' }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" className={s.linkBtn} onClick={() => fileRef.current?.click()} disabled={busy}>{reference ? 'Change reference picture' : 'Add a reference picture'}</button>
          {reference && <button type="button" className={s.linkBtn} onClick={() => setReference(null)} disabled={busy}>Remove</button>}
        </div>
        <div className={`${s.small} ${s.muted}`}>{note}</div>
      </div>
    </div>
  )
  const ideas = (list: string[], onPick: (idea: string) => void) => (
    <div className={s.studioIdeas}>{list.map(i => <button key={i} type="button" className={s.studioIdea} onClick={() => onPick(i)} disabled={busy}>{i}</button>)}</div>
  )
  const detailsBox = (
    <div className={s.studioDetails}>
      <div className={s.studioDetailsHead}><span>Product details sent with it</span>
        {!editDetails && <button type="button" className={s.linkBtn} onClick={() => setEditDetails(true)} disabled={busy}>Edit</button>}</div>
      {editDetails
        ? <textarea aria-label="Details sent with the picture" className={s.input} style={{ height: 'auto', padding: '8px 10px', resize: 'vertical', marginTop: 4 }} rows={2} maxLength={MAX_DETAILS} value={details}
            onChange={e => setDetails(e.target.value)} disabled={busy} placeholder="Product, size and material. Nothing is sent when this is empty." autoFocus />
        : <div className={s.studioDetailsText}>{details.trim() || <span className={s.muted}>None. Nothing is sent.</span>}</div>}
      <div className={`${s.small} ${s.muted}`}>Keeps the size right. Never written on the picture.</div>
    </div>
  )
  // Resize table fills Change it's box with the base rule's words; they can be edited, and nothing is paid until the button.
  const resize = table && (
    <div className={s.studioDetails} data-resize>
      <div className={s.studioDetailsHead}><span>Resize table to {table.length} × {table.width} in</span></div>
      <div className={`${s.small} ${s.muted}`}>{table.bases.length > 1 ? 'Pedestal table: choose one pedestal or two.' : table.bases[0] === 2 ? `Pedestal table: above 42 in it needs two${table.castIron ? '. Cast iron bases are not joined.' : ', joined at the bottom.'}` : 'Pick what the picture shows.'}</div>
      <div className={s.studioIdeas}>{tableChoices(table).map(n => <button key={n} type="button" className={s.studioIdea} disabled={busy}
        onClick={() => { setInstruction(tableInstruction(table, n)); setTab('change'); setErr('') }}>{n === 'same' ? 'Keep legs or frame' : n === 1 ? 'One centre pedestal' : n === 'round' ? 'Two pedestals, metal base with round ends' : n === 'square' ? 'Two pedestals, metal base with square corners' : n === 'wood' ? 'Two pedestals, wooden base' : 'Two pedestals, separate cast iron bases'}</button>)}</div>
    </div>
  )
  const tool = (t: Tab, label: string, Icon: typeof Sparkles) => (
    <button type="button" role="tab" className={s.studioTool} aria-selected={tab === t} onClick={() => { setTab(t); setErr('') }} disabled={busy}><Icon size={18} aria-hidden />{label}</button>
  )
  const primary = (label: string, Icon: typeof Sparkles | null, disabled: boolean, onClick: () => void) => (
    <button type="button" className={`${s.btn} ${s.btnPrimary} ${s.studioGo}`} disabled={busy || disabled} onClick={onClick}>
      {busy ? (tab === 'crop' ? 'Saving…' : 'Making the picture…') : <>{Icon && <Icon size={15} aria-hidden />}{label}</>}</button>
  )

  let panel
  if (result && tab !== 'crop') {
    panel = (
      <div className={s.studioPanelBody} data-refine>
        <div className={s.studioOk}><Check size={16} aria-hidden /><span>Version {selected + 1} is ready. Check the angle and materials, then use it.</span></div>
        <label className={s.field}><span>Not quite right? Change this version</span>
          <textarea className={s.input} style={{ height: 'auto', padding: '8px 10px', resize: 'vertical' }} rows={2} value={refine} maxLength={MAX_INSTRUCTION} onChange={e => setRefine(e.target.value)} disabled={busy}
            placeholder="e.g. lighter wood, straight legs, remove the cushion" /></label>
        {ideas(REFINE_IDEAS, i => setRefine(r => addIdea(r, i)))}
        {referenceBox('Optional. Used only for the parts you change.')}
        {detailsBox}
        <div className={s.studioGoWrap}>
          <CreditNote cost={2} refreshKey={busy} />
          <button type="button" className={`${s.btn} ${s.studioGo}`} disabled={busy || refine.trim().length < 3} onClick={() => void run(refine.trim())}>{busy ? 'Making the picture…' : 'Make these changes'}</button>
          {tab === 'clean'
            ? <button type="button" className={s.linkBtn} style={{ justifySelf: 'center' }} disabled={busy} onClick={() => void run()}><RotateCcw size={14} aria-hidden /> Clean up the original again</button>
            : <button type="button" className={s.linkBtn} style={{ justifySelf: 'center' }} disabled={busy} onClick={() => setSelected(-1)}><RotateCcw size={14} aria-hidden /> Start again from the original</button>}
        </div>
      </div>
    )
  } else if (tab === 'clean') {
    panel = (
      <div className={s.studioPanelBody}>
        <div className={s.studioWhat}>Turns a client&apos;s unclear photo (WhatsApp, screenshot, blurred PDF) into a sharp catalogue picture.</div>
        <ul className={s.studioTicks}>
          <li><Check size={16} aria-hidden />Same design, materials and colours</li>
          <li><Check size={16} aria-hidden />Same angle for every table; other products turned to a front corner</li>
          <li><Check size={16} aria-hidden />Clean white background, studio light</li>
        </ul>
        {resize}
        {detailsBox}
        <div className={s.studioGoWrap}><CreditNote cost={2} refreshKey={busy} />{primary('Clean up picture', Sparkles, false, () => void run())}</div>
      </div>
    )
  } else if (tab === 'change') {
    panel = (
      <div className={s.studioPanelBody}>
        {resize}
        <label className={s.field}><span>What should change?</span>
          <textarea id="studio-change" className={s.input} style={{ height: 'auto', padding: '8px 10px', resize: 'vertical' }} rows={2} value={instruction} maxLength={MAX_INSTRUCTION}
            onChange={e => setInstruction(e.target.value)} disabled={busy} placeholder="Walnut finish, add arms, fabric in mustard velvet…" /></label>
        {ideas(CHANGE_IDEAS, i => setInstruction(t => addIdea(t, i)))}
        <div className={`${s.small} ${s.muted}`}>Everything you do not mention stays the same.</div>
        {referenceBox('Optional. A fabric swatch or a similar product.')}
        {detailsBox}
        <div className={s.studioGoWrap}><CreditNote cost={2} refreshKey={busy} />{primary('Make the change', Wand2, instruction.trim().length < 3, () => void run())}</div>
      </div>
    )
  } else {
    panel = (
      <div className={s.studioPanelBody}>
        {result
          ? <>
              <div className={s.studioOk}><Check size={16} aria-hidden /><span>Version {selected + 1} is ready.</span></div>
              <button type="button" className={s.linkBtn} style={{ justifySelf: 'start' }} disabled={busy} onClick={() => setSelected(-1)}><RotateCcw size={14} aria-hidden /> Crop the original again</button>
            </>
          : <>
              <div className={s.studioWhat}>Drag on the picture to draw the part to keep. Free, done on this computer.</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className={s.btn} onClick={() => { setTurns(t => (t + 1) % 4); setBox(WHOLE) }} disabled={busy || !img}><RotateCw size={14} aria-hidden /> Rotate</button>
                <button type="button" className={s.btn} onClick={() => setBox(WHOLE)} disabled={busy || !img}>Select all</button>
              </div>
              <div className={s.studioGoWrap}>{primary('Apply', Crop, !img, () => void run())}</div>
            </>}
      </div>
    )
  }

  const closable = !(busy || versions.length)
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (closable) onClose() })
  const frame = (p: string, label: string, isNew: boolean) => (
    <figure className={`${s.studioFrame} ${isNew ? s.studioFrameNew : ''}`}>
      <figcaption className={`${s.studioTag} ${isNew ? s.studioTagNew : ''}`}>{label}</figcaption>
      <Pic src={url(p)} alt={isNew ? 'New picture' : 'Current picture'} className={s.studioPic} />
      {busy && (isNew || !result) && <div className={s.studioBusy} role="status"><div className={s.studioBusyBox}><span className={s.studioSpin} aria-hidden />
        <b>{tab === 'crop' ? 'Saving the picture' : 'Making your picture'}</b><span className={`${s.small} ${s.muted}`}>{tab === 'crop' ? 'A moment.' : 'Usually under a minute. Keep this open.'}</span></div></div>}
    </figure>
  )
  return (
    <div className={s.scrim} onClick={closable ? onClose : undefined}>
      <div ref={dialogRef} tabIndex={-1} className={s.modal} style={{ maxWidth: 1000 }} onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="studio-title">
        <div className={s.cardHead}><h2 id="studio-title">Improve picture</h2>{name && <span className={`${s.small} ${s.muted}`}>{name}</span>}<span className={s.spacer} />
          <button type="button" className={s.iconBtn} onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
        <div className={s.studioBody}>
          <div className={s.studioStage}>
            {result && (
              <div className={s.studioSeg} role="group" aria-label="How to show the pictures">
                <button type="button" aria-pressed={!newOnly} onClick={() => setNewOnly(false)}>Side by side</button>
                <button type="button" aria-pressed={newOnly} onClick={() => setNewOnly(true)}>New only</button>
              </div>
            )}
            <div className={`${s.studioFrames} ${result && !newOnly ? s.studioFramesTwo : ''}`}>
              {tab === 'crop' && !result
                ? <figure className={s.studioFrame}>{img ? <CropBox img={img} turns={turns} box={box} onBox={setBox} disabled={busy} /> : <span className={`${s.small} ${s.muted}`}>Opening the picture…</span>}</figure>
                : <>
                    {(!result || !newOnly) && frame(path, result ? 'Original' : 'Current picture', false)}
                    {result && frame(result, `Version ${selected + 1}`, true)}
                  </>}
            </div>
            {versions.length > 0 && (
              <div className={s.studioVersions} role="group" aria-label="Versions">
                <span className={`${s.small} ${s.muted}`}>Versions</span>
                {['', ...versions].map((p, i) => (
                  <button key={i} type="button" className={s.studioThumb} aria-pressed={selected === i - 1} aria-label={i ? `Version ${i}` : 'Original'} onClick={() => setSelected(i - 1)} disabled={busy}>
                    <Pic src={url(i ? p : path)} alt="" /><i>{i || 'Orig'}</i></button>
                ))}
              </div>
            )}
          </div>
          <div className={s.studioPanel}>
            <div className={s.studioTools} role="tablist">{tool('clean', 'Clean up', Sparkles)}{tool('change', 'Change it', Wand2)}{tool('crop', 'Crop & rotate', Crop)}</div>
            {panel}
            {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
          </div>
        </div>
        <div className={s.cardHead} style={{ borderTop: '1px solid var(--boe-border)', borderBottom: 0 }}>
          <span className={`${s.small} ${s.muted}`}>{result ? `Version ${selected + 1} will replace the picture on this line.` : 'Nothing changes on the quotation until you press "Use this picture".'}</span>
          <span className={s.spacer} />
          {versions.length === 0
            ? <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
            : <>
                <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Keep original</button>
                <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !result} onClick={() => result && onUse(result)}><Check size={15} aria-hidden /> Use this picture</button>
              </>}
        </div>
      </div>
    </div>
  )
}

'use client'

// Pricing > Training > Upload workings (owner, 2 Dec 2026, built from the mock-up they approved). Our own pricing sheets,
// one product each, are added in a batch, read, checked one by one and submitted as ordinary training cases. Nothing is
// kept until a product is saved or submitted: until then the sheets live only in this browser tab.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, Upload } from 'lucide-react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { createClient } from '@/lib/supabase/client'
import { formatINR } from '@/lib/currency'
import { askBeforeLeaving } from '@/lib/navigation/leaveGuard'
import { productType, TYPE_LABEL } from '@/lib/pricing/features'
import { base64Of, cutPictures, filePages, scanKind, type ScanPage } from '@/lib/quotations/scanPages'
import type { Box } from '@/lib/quotations/scanReading'
import { buildUp, emptyBoxes, withPct, boxPct, type BoxKind, type Boxes } from '@/lib/pricing/training/boxes'
import { KIND_LABEL, emptyForm, emptyLine, newWoods, num, sizeOf, totals, usesQuantity, workCase, type CaseForm, type Line } from '@/lib/pricing/training/doc'
import { priceCheck } from '@/lib/pricing/training/draft'
import { fetchAccess, fetchPartRates, fetchWoods, readSheet, saveCase, saveWood, submitCase, trainingKeys, uploadPhoto, uploadScan, type TrainingError } from '@/lib/pricing/training/api'
import { CORRECTED, followName, needsPct, priceLevel, savedLines, setWood, sheetBoxes, sheetForm, sheetLines, sheetProblems, WORKINGS_ACCEPT, type Priced, type SheetReading } from '@/lib/pricing/training/workings'
import t from './training.module.css'

// shortcut: 30 sheets a batch, read two at a time; the server allows 40 readings a minute. Raise both together if batches grow.
const MAX_SHEETS = 30
const AT_ONCE = 2
const PRICED_LABEL: Record<Priced, string> = { without: 'Without overhead and margin', with: 'With overhead and margin' }

type Picture = { blob: Blob; url: string }
export type Item = {
  key: number
  page: ScanPage
  url: string
  status: 'new' | 'reading' | 'read' | 'failed' | 'saved' | 'submitted'
  busy: boolean
  error: string
  issues: string[]
  priced: Priced
  reading: SheetReading | null
  form: CaseForm
  lines: Line[]
  boxes: Boxes
  box: Box | null
  picture: Picture | null
  caseId: string | null
}

const kept = (i: Item) => i.status === 'saved' || i.status === 'submitted'
const message = (e: unknown) => (e as TrainingError)?.message || 'Something went wrong. Try again.'
const nameOf = (i: Item) => i.form.name.trim() || i.page.label
const woodOf = (lines: readonly Line[]) => lines.find(l => l.kind === 'structure')?.material ?? ''

/** What a sheet still needs, for its chip and its row in the summary. */
export function badgeOf(i: Item): [string, string] {
  if (i.status === 'submitted') return ['Submitted', 'boe-badge-completed']
  if (i.status === 'saved') return ['Saved for later', 'boe-badge-pending']
  if (i.status === 'failed') return ['Not read', 'boe-badge-waiting']
  if (i.status !== 'read') return ['Reading…', 'boe-badge-pending']
  if (needsPct(i)) return ['Needs %', 'boe-badge-waiting']
  return sheetProblems(i, true).length ? ['Check', 'boe-badge-waiting'] : ['Ready', 'boe-badge-completed']
}

/** Cost, what is added and the selling price of one sheet, as the screen shows them. */
export function money(i: Pick<Item, 'priced' | 'lines' | 'boxes' | 'form'>) {
  const size = sizeOf(i.form)
  if (i.priced === 'with') return { cost: null, overhead: 0, margin: 0, total: totals(i.lines, size).total }
  const b = buildUp(i.lines, i.boxes, size)
  return { cost: b.cost, overhead: b.overhead, margin: b.margin, total: b.total }
}

export function UploadWorkings() {
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const access = useQuery({ queryKey: trainingKeys.access, queryFn: () => fetchAccess(supabase), retry: false })
  const woods = useQuery({ queryKey: trainingKeys.woods, queryFn: () => fetchWoods(supabase), enabled: access.isSuccess, retry: false })
  // The chair percentages come from Pricing > Rates. A failed read leaves the boxes blank for the person to fill.
  const partRates = useQuery({ queryKey: trainingKeys.partRates, queryFn: () => fetchPartRates(supabase), enabled: access.isSuccess, retry: false })

  const [step, setStep] = useState<'add' | 'check' | 'done'>('add')
  const [items, setItems] = useState<Item[]>([])
  const [open, setOpen] = useState(0)
  const [batch, setBatch] = useState<Priced | null>(null)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const nextKey = useRef(1)
  const urls = useRef<string[]>([])
  const closers = useRef<(() => void)[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const made = urls.current, shut = closers.current
    return () => { made.forEach(u => URL.revokeObjectURL(u)); shut.forEach(c => c()) }
  }, [])

  const unsaved = items.some(i => !kept(i))
  useEffect(() => {
    if (!unsaved) return
    // Closing the tab and following a link inside the app both lose sheets that are not saved.
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    const onLink = askBeforeLeaving(() => true)
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', onLink, true)
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', onLink, true) }
  }, [unsaved])

  const urlOf = (b: Blob) => { const u = URL.createObjectURL(b); urls.current.push(u); return u }
  const patch = (key: number, p: Partial<Item> | ((i: Item) => Partial<Item>)) => setItems(all => all.map(i => (i.key === key ? { ...i, ...(typeof p === 'function' ? p(i) : p) } : i)))

  async function addFiles(files: FileList | null) {
    if (!files?.length) return
    setError(''); setAdding(true)
    let count = items.length
    for (const file of Array.from(files)) {
      const kind = scanKind(file)
      if (kind !== 'photo' && kind !== 'pdf') { setError(`${file.name}: use a phone photo (JPG, PNG, WebP) or a PDF.`); continue }
      try {
        const got = await filePages(file, count + 1, () => {})
        closers.current.push(got.close)
        const room = MAX_SHEETS - count
        if (got.pages.length > room) setError(`Up to ${MAX_SHEETS} sheets at a time. The rest were left out.`)
        const made = got.pages.slice(0, Math.max(0, room)).map((page): Item => ({
          key: nextKey.current++, page, url: urlOf(page.jpeg), status: 'new', busy: false, error: '', issues: [], priced: 'without',
          reading: null, form: emptyForm(), lines: [], boxes: emptyBoxes(), box: null, picture: null, caseId: null,
        }))
        count += made.length
        setItems(all => [...all, ...made])
      } catch (e) { setError(message(e)) }
    }
    setAdding(false)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function cut(page: ScanPage, box: Box): Promise<Picture | null> {
    const [blob] = await cutPictures([page], [{ ...box, page: page.n }])
    return blob ? { blob, url: urlOf(blob) } : null
  }

  async function readOne(it: Item, priced: Priced) {
    patch(it.key, { status: 'reading', error: '', priced })
    try {
      const r = await readSheet(supabase, await base64Of(it.page.jpeg))
      const read = sheetLines(r)
      const known = woods.data?.find(w => w.name.trim().toLowerCase() === r.wood.trim().toLowerCase())?.name
      const lines = known ? setWood(read, known) : read
      const picture = r.picture ? await cut(it.page, r.picture) : null
      patch(it.key, { status: 'read', reading: r, form: sheetForm(r), lines, boxes: sheetBoxes(r.name, priced, lines, partRates.data ?? []), box: r.picture, picture })
    } catch (e) { patch(it.key, { status: 'failed', error: message(e) }) }
  }

  async function readAll() {
    if (!batch) return
    const queue = items.filter(i => i.status === 'new' || i.status === 'failed')
    setStep('check'); setOpen(queue[0]?.key ?? items[0]?.key ?? 0)
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await readOne(next, batch)
    }))
  }

  async function keep(it: Item, send: boolean) {
    const found = sheetProblems(it, send)
    patch(it.key, { issues: found, error: '' })
    if (found.length || !access.data) return
    patch(it.key, { busy: true })
    let form: CaseForm = { ...it.form, price_level: priceLevel(it) }
    try {
      // Each upload is remembered as soon as it works, so trying again never keeps a second copy.
      if (!form.image_path && it.picture) {
        const { path } = await uploadPhoto(supabase, access.data.uid, it.picture.blob)
        form = { ...form, image_path: path }
        patch(it.key, i => ({ form: { ...i.form, image_path: path } }))
      }
      if (!form.scan_path) {
        const path = await uploadScan(supabase, access.data.uid, it.page.jpeg)
        form = { ...form, scan_path: path }
        patch(it.key, i => ({ form: { ...i.form, scan_path: path } }))
      }
      const id = await saveCase(supabase, it.caseId, form, savedLines(it))
      patch(it.key, { caseId: id })
      const added = woods.data ? newWoods(it.lines, woods.data.map(w => w.name)) : []
      if (added.length) { await Promise.all(added.map(w => saveWood(supabase, w, null).catch(() => null))); void qc.invalidateQueries({ queryKey: trainingKeys.woods }) }
      if (send) await submitCase(supabase, id)
      patch(it.key, { status: send ? 'submitted' : 'saved', busy: false })
      void qc.invalidateQueries({ queryKey: trainingKeys.list })
      void qc.invalidateQueries({ queryKey: trainingKeys.library })
      const next = items.find(i => i.key !== it.key && !kept(i))
      // Only move on if the person is still looking at the sheet that has just been kept.
      if (next) setOpen(now => (now === it.key ? next.key : now))
      else setStep('done')
    } catch (e) { patch(it.key, { busy: false, error: message(e) }) }
  }

  function startOver() {
    if (unsaved && !window.confirm('Some sheets are not saved or submitted. Leave them and start again?')) return
    setItems([]); setBatch(null); setError(''); setStep('add')
  }

  const err = access.error as TrainingError | null
  const it = items.find(i => i.key === open) ?? items[0]
  const done = items.filter(i => i.status === 'submitted').length
  const toRead = items.filter(i => i.status === 'new' || i.status === 'failed').length

  return (
    <div className={t.wrap}>
      <div className={t.head}>
        <div>
          <div className={t.muted}><Link href="/pricing/training">Training</Link> / Upload workings</div>
          <h1 className={t.h1}>{step === 'add' ? 'Upload pricing workings' : step === 'check' ? 'Check what was read' : `${done} submitted, ${items.length - done} waiting for you`}</h1>
          {step === 'add' && <p className={t.sub}>One sheet per product: its picture, materials and amounts. Nothing counts until you check it and submit.</p>}
        </div>
        <ol className={t.steps} aria-label="Steps">
          {(['add', 'check', 'done'] as const).map((s, n) => <li key={s} aria-current={step === s ? 'step' : undefined}>{n + 1} {s === 'add' ? 'Add' : s === 'check' ? 'Check' : 'Submitted'}</li>)}
        </ol>
      </div>

      {err && <div className={`boe-callout ${err.kind === 'not_set_up' ? 'boe-callout-warning' : 'boe-callout-error'}`} role="alert">{err.message}</div>}
      {access.data && !access.data.create && <div className="boe-callout boe-callout-info">To upload workings, ask an admin for Create on Pricing.</div>}
      {error && <div className="boe-callout boe-callout-error" role="alert">{error}</div>}

      {step === 'add' && access.data?.create && <>
        <section className={t.card} aria-label="Your sheets">
          <div className={t.cardH}>Your sheets <span className={t.muted}>{items.length ? `${items.length} added` : 'Phone photos or PDF'}</span></div>
          <div className={t.cardB}>
            <input ref={fileRef} type="file" accept={WORKINGS_ACCEPT} multiple hidden onChange={e => addFiles(e.target.files)} />
            <div className={t.thumbs}>
              {items.map((i, n) => (
                <figure key={i.key} className={t.thumbSheet}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a page picture held in this tab */}
                  <img src={i.url} alt={`Sheet ${n + 1}: ${i.page.label}`} />
                  <figcaption>Sheet {n + 1}<button type="button" className="boe-btn boe-btn-text" onClick={() => setItems(all => all.filter(x => x.key !== i.key))}>Remove</button></figcaption>
                </figure>
              ))}
              <button type="button" className={t.addSheet} disabled={adding || items.length >= MAX_SHEETS} onClick={() => fileRef.current?.click()}>
                <Upload size={20} aria-hidden /><b>{adding ? 'Opening…' : items.length ? 'Add more sheets' : 'Add sheets'}</b><span className={t.muted}>Phone photos or PDF</span>
              </button>
            </div>
          </div>
        </section>
        <section className={t.card} aria-label="Overhead and margin">
          <fieldset className={`${t.cardB} ${t.ask}`}>
            <legend>Are the prices on these sheets with overhead and margin?</legend>
            {(['without', 'with'] as const).map(p => (
              <label key={p} className={t.choice}>
                <input type="radio" name="priced" checked={batch === p} onChange={() => setBatch(p)} />
                <span><b>{PRICED_LABEL[p]}</b><span className={t.muted}>{p === 'without' ? 'The amounts are costs. Overhead % and margin % are added.' : 'The amounts are already selling prices. Nothing is added.'}</span></span>
              </label>
            ))}
            <span className={t.muted}>You can change this for any one sheet while checking it.</span>
          </fieldset>
        </section>
        <div className={t.row}>
          <button type="button" className="boe-btn boe-btn-primary" disabled={!batch || !toRead || adding || partRates.isPending} onClick={readAll}>Read {toRead} sheet{toRead === 1 ? '' : 's'}</button>
          <span className={t.muted}>Reading uses AI credit.</span>
        </div>
      </>}

      {step === 'check' && it && <>
        <div className={t.strip} role="group" aria-label="Sheets in this upload">
          {items.map(i => (
            <button key={i.key} type="button" className={t.sheetChip} aria-pressed={i.key === it.key} onClick={() => setOpen(i.key)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a picture held in this tab */}
              <img src={i.picture?.url ?? i.url} alt="" />
              <span><b>{nameOf(i)}</b><span className={`boe-badge ${badgeOf(i)[1]}`}>{badgeOf(i)[0]}</span></span>
            </button>
          ))}
        </div>
        <CheckSheet key={it.key} item={it} woods={(woods.data ?? []).map(w => w.name)}
          change={p => patch(it.key, i => {
            const next: Partial<Item> = { ...(typeof p === 'function' ? p(i) : p), issues: [] }
            if (next.form) next.boxes = followName(i, i.form.name, next.form.name, partRates.data ?? [])
            return next
          })}
          onBox={async box => { const picture = box ? await cut(it.page, box) : null; patch(it.key, i => ({ box: picture ? box : null, picture, form: { ...i.form, image_path: null } })) }}
          onPriced={priced => patch(it.key, i => ({ priced, boxes: sheetBoxes(i.form.name, priced, i.lines, partRates.data ?? []), issues: [] }))}
          onRetry={() => readOne(it, it.priced)} onSubmit={() => keep(it, true)} onLater={() => keep(it, false)} />
        <div className={t.row}><button type="button" className="boe-btn boe-btn-text" onClick={() => setStep('done')}>See the summary</button></div>
      </>}

      {step === 'done' && <>
        <section className={t.card} aria-label="Products from this upload">
          <div className={t.scroll}>
            <table className="boe-table">
              <thead><tr><th>Product</th><th className={`num ${t.hideSmall}`}>Cost</th><th className={`num ${t.hideSmall}`}>Overhead + margin</th><th className="num">Selling / piece</th><th className={`num ${t.hideSmall}`}>Minimum order</th><th>Status</th></tr></thead>
              <tbody>
                {items.map(i => {
                  const m = money(i)
                  const size = [i.form.width_in, i.form.depth_in, i.form.height_in].filter(Boolean)
                  const added = !i.reading ? '–' : i.priced === 'with' ? 'included' : needsPct(i) ? 'not set' : `${boxPct(i.boxes.overhead) || 0}% + ${boxPct(i.boxes.margin) || 0}%`
                  return (
                    <tr key={i.key}>
                      <td><div className={t.nameCell}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- a picture held in this tab */}
                        <img className={t.thumb} src={i.picture?.url ?? i.url} alt="" />
                        <div style={{ minWidth: 0 }}>
                          {i.caseId ? <Link href={`/pricing/training/${i.caseId}`} className={t.name}>{nameOf(i)}</Link> : <button type="button" className="boe-btn boe-btn-text" onClick={() => { setOpen(i.key); setStep('check') }}>{nameOf(i)}</button>}
                          <div className={t.muted}>{size.length ? `${size.join(' × ')} in` : 'No size written'}</div>
                        </div>
                      </div></td>
                      <td className={`num ${t.hideSmall}`}>{!i.reading || m.cost === null ? '–' : formatINR(m.cost)}</td>
                      <td className={`num ${t.hideSmall}`}>{added}</td>
                      <td className="num">{i.reading && !needsPct(i) ? <b>{formatINR(m.total)}{num(i.form.per_set) ? ` / set of ${num(i.form.per_set)}` : ''}</b> : '–'}</td>
                      <td className={`num ${t.hideSmall}`}>{i.form.moq || '–'}</td>
                      <td><span className={`boe-badge ${badgeOf(i)[1]}`}>{badgeOf(i)[0]}</span></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
        <div className={t.row}>
          <button type="button" className="boe-btn boe-btn-primary" onClick={startOver}><Upload size={16} aria-hidden /> Upload more sheets</button>
          <Link href="/pricing/training" className="boe-btn boe-btn-secondary">Back to Training</Link>
        </div>
      </>}
    </div>
  )
}

type CheckProps = {
  item: Item
  woods: string[]
  change: (p: Partial<Item> | ((i: Item) => Partial<Item>)) => void
  onBox: (box: Box | null) => void
  onPriced: (p: Priced) => void
  onRetry: () => void
  onSubmit: () => void
  onLater: () => void
}

/** One sheet beside what was read from it. Everything read can be changed. */
export function CheckSheet({ item: it, woods, change, onBox, onPriced, onRetry, onSubmit, onLater }: CheckProps) {
  const [drawing, setDrawing] = useState(false)
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null)
  const edit = (patch: Partial<CaseForm>) => change(i => ({ form: { ...i.form, ...patch } }))
  const editLine = (n: number, patch: Partial<Line>) => change(i => ({ lines: i.lines.map((l, k) => (k === n ? { ...l, ...patch } : l)) }))
  const setPct = (kind: BoxKind, value: string) => change(i => ({ boxes: { ...i.boxes, [kind]: { ...withPct(i.boxes[kind], value), rate_key: '' } } }))

  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    const inside = (v: number) => Math.max(0, Math.min(100, v * 100))
    return { x: inside((e.clientX - r.left) / r.width), y: inside((e.clientY - r.top) / r.height) }
  }
  const boxFrom = (d: NonNullable<typeof drag>): Box => ({ page: 1, x: Math.min(d.x, d.x2), y: Math.min(d.y, d.y2), w: Math.abs(d.x2 - d.x), h: Math.abs(d.y2 - d.y) })
  const finish = () => {
    if (!drag) return
    const box = boxFrom(drag)
    setDrag(null)
    if (box.w >= 4 && box.h >= 4) { setDrawing(false); onBox(box) }
  }
  const shown = drag ? boxFrom(drag) : it.box

  const sheet = (
    <section className={`${t.card} ${t.sheetCard}`} aria-label="The sheet">
      <div className={t.cardH}>Your sheet <span className={t.muted}>Kept with the product, Pricing only</span></div>
      <div className={t.cardB}>
        <div className={t.sheetImg} data-drawing={drawing || undefined}
          onPointerDown={e => { if (!drawing) return; e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); setDrag({ ...p, x2: p.x, y2: p.y }) }}
          onPointerMove={e => { if (drag) { const p = at(e); setDrag(d => (d ? { ...d, x2: p.x, y2: p.y } : d)) } }}
          onPointerUp={finish} onPointerCancel={() => setDrag(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a page picture held in this tab */}
          <img src={it.url} alt={`The sheet: ${it.page.label}`} draggable={false} />
          {shown && <span className={t.drawBox} style={{ left: `${shown.x}%`, top: `${shown.y}%`, width: `${shown.w}%`, height: `${shown.h}%` }} aria-hidden />}
        </div>
        {it.status === 'read' && <div className={t.row}>
          <button type="button" className="boe-btn boe-btn-secondary" aria-pressed={drawing} onClick={() => setDrawing(d => !d)}>{drawing ? 'Cancel' : it.picture ? 'Mark the picture again' : 'Mark the product picture'}</button>
          {it.picture && !drawing && <button type="button" className="boe-btn boe-btn-text" onClick={() => onBox(null)}>No picture</button>}
          {drawing && <span className={t.muted} role="status">Drag a box around the product on the sheet.</span>}
        </div>}
      </div>
    </section>
  )

  if (it.status !== 'read') {
    return (
      <div className={t.upTwo}>
        {sheet}
        <section className={t.card} aria-label="What was read">
          <div className={t.cardH}>What was read</div>
          <div className={t.cardB}>
            {(it.status === 'new' || it.status === 'reading') && <p className={t.muted} role="status">Reading this sheet. It takes a few seconds…</p>}
            {it.status === 'failed' && <><div className="boe-callout boe-callout-error" role="alert">{it.error}</div><div className={t.row}><button type="button" className="boe-btn boe-btn-secondary" onClick={onRetry}>Read it again</button></div></>}
            {kept(it) && <p style={{ margin: 0 }}>{it.status === 'submitted' ? 'Submitted to the price estimator.' : 'Saved, not submitted.'} <Link href={`/pricing/training/${it.caseId}`}>Open the case</Link></p>}
          </div>
        </section>
      </div>
    )
  }

  const f = it.form
  const work = workCase(it.lines, sizeOf(f))
  const m = money(it)
  const written = it.reading?.statedTotal ?? null
  const check = priceCheck(totals(it.lines, sizeOf(f)).total, written)
  const wood = woodOf(it.lines)
  const structure = it.lines.some(l => l.kind === 'structure')
  const upholstered = it.lines.some(l => /upholst|fabric|cushion/i.test(l.element))
  const type = productType(f.name)
  const waiting = needsPct(it)
  const look = it.reading?.missing ?? []

  return (
    <div className={t.upTwo}>
      {sheet}
      <section className={t.card} aria-label="What was read">
        <div className={t.cardH}>What was read <span className={t.muted}>Change anything that is wrong</span></div>
        <div className={t.cardB}>
          {waiting && <div className="boe-callout boe-callout-warning" role="status"><div><span className="boe-callout-title">Needs you before it can be submitted</span>Enter overhead % or margin %. None is set for this product.</div></div>}
          {look.length > 0 && <div className="boe-callout boe-callout-info"><div><span className="boe-callout-title">Please look</span><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{look.map(x => <li key={x}>{x}</li>)}</ul></div></div>}

          <div className={t.prod}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture held in this tab */}
            {it.picture ? <img src={it.picture.url} alt="The product, cut from the sheet" /> : <span className={t.noPicture}>No picture</span>}
            <div className={t.field}>
              <label className={t.field}><span className="boe-input-label">Name <span className="boe-req">*</span></span><input className="boe-input" value={f.name} maxLength={160} onChange={e => edit({ name: e.target.value })} /></label>
              <span className={t.muted}>Counted as: {type ? TYPE_LABEL[type] : 'no known type'}.</span>
            </div>
          </div>

          <div className={t.fields}>
            <label className={`${t.field} ${t.span2}`}><span className="boe-input-label">Wood</span>
              <select className="boe-input" value={wood} disabled={!structure} onChange={e => change(i => ({ lines: setWood(i.lines, e.target.value) }))}>
                <option value="">{structure ? 'Choose the wood' : 'No wood row'}</option>
                {(wood && !woods.includes(wood) ? [wood, ...woods] : woods).map(w => <option key={w} value={w}>{w}</option>)}
              </select></label>
            <label className={`${t.field} ${t.span2}`}><span className="boe-input-label">Minimum order (pieces)</span><input className="boe-input" inputMode="numeric" value={f.moq} placeholder="Not written" onChange={e => edit({ moq: e.target.value })} /></label>
            <label className={t.field}><span className="boe-input-label">Width (in)</span><input className="boe-input" inputMode="decimal" value={f.width_in} placeholder="Not written" onChange={e => edit({ width_in: e.target.value })} /></label>
            <label className={t.field}><span className="boe-input-label">Depth (in)</span><input className="boe-input" inputMode="decimal" value={f.depth_in} placeholder="Not written" onChange={e => edit({ depth_in: e.target.value })} /></label>
            <label className={t.field}><span className="boe-input-label">Height (in)</span><input className="boe-input" inputMode="decimal" value={f.height_in} placeholder="Not written" onChange={e => edit({ height_in: e.target.value })} /></label>
            <label className={t.field}><span className="boe-input-label">Set of (pieces)</span><input className="boe-input" inputMode="numeric" value={f.per_set} placeholder="Per piece" onChange={e => edit({ per_set: e.target.value })} /></label>
          </div>

          <table className={t.rows}>
            <thead><tr><th>Material, as written</th><th className={t.num}>Amount (₹)</th><th aria-label="Remove" /></tr></thead>
            <tbody>
              {it.lines.map((l, n) => {
                const typed = !l.calc && !usesQuantity(l)
                return (
                  <tr key={n}>
                    <td>
                      <input className="boe-input" aria-label={`Row ${n + 1}, what it is`} value={l.element} maxLength={120} onChange={e => editLine(n, { element: e.target.value })} />
                      {l.reasoning === CORRECTED && <span className="boe-badge boe-badge-waiting">{CORRECTED}</span>}
                      {(l.kind === 'overhead' || l.kind === 'margin') && <span className={t.muted}>{KIND_LABEL[l.kind]}, as written on the sheet</span>}
                      {!typed && <span className={t.muted}>{usesQuantity(l) ? `${l.quantity} ${l.unit} × ${l.rate}` : work[n].note}</span>}
                    </td>
                    {/* Typing an amount over a worked-out row makes it a plain amount: what the person says wins. */}
                    <td><input className={`boe-input ${t.amountIn}`} inputMode="decimal" aria-label={`Row ${n + 1}, amount`} value={typed ? l.amount : String(work[n].amount)} onChange={e => editLine(n, { amount: e.target.value, quantity: '', rate: '', unit: '', calc: null, rate_key: '' })} /></td>
                    <td><button type="button" className={t.iconBtn} aria-label={`Remove row ${n + 1}`} onClick={() => change(i => ({ lines: i.lines.filter((_, k) => k !== n) }))}><Trash2 size={16} aria-hidden /></button></td>
                  </tr>
                )
              })}
              <tr className={t.sum}><td>{it.priced === 'with' ? 'Price' : 'Cost'}</td><td className={t.num}>{formatINR(m.cost ?? m.total)}</td><td /></tr>
            </tbody>
          </table>
          <button type="button" className="boe-btn boe-btn-text" style={{ justifySelf: 'start' }} onClick={() => change(i => ({ lines: [...i.lines, emptyLine()] }))}><Plus size={16} aria-hidden /> Add a row</button>
          {check?.ok && <div className="boe-callout boe-callout-success">The rows add up to the {formatINR(written!)} written on the sheet.</div>}
          {check && !check.ok && <div className="boe-callout boe-callout-warning" role="status">The sheet says {formatINR(written!)}, the rows add up to {formatINR(totals(it.lines, sizeOf(f)).total)}. Check the amounts.</div>}
          {!check && <span className={t.muted}>No total is written on this sheet, so there is nothing to compare with.</span>}

          <div className={t.upBuild}>
            <div className={t.upLine}><b>{PRICED_LABEL[it.priced]}</b><button type="button" className="boe-btn boe-btn-secondary" onClick={() => onPriced(it.priced === 'without' ? 'with' : 'without')}>Change</button></div>
            {it.priced === 'without' ? <>
              {(['overhead', 'margin'] as const).map(k => (
                <div key={k} className={t.upLine}>
                  <label className={t.upPct}>{KIND_LABEL[k]} <input className="boe-input" inputMode="decimal" value={boxPct(it.boxes[k])} onChange={e => setPct(k, e.target.value)} /> %</label>
                  <span className={t.muted}>{boxPct(it.boxes[k]).trim() ? formatINR(m[k]) : 'not set'}</span>
                </div>
              ))}
              <span className={t.muted}>Both on the cost.{it.boxes.overhead.rate_key || it.boxes.margin.rate_key ? ' Filled from your chair rates.' : ''}</span>
            </> : <span className={t.muted}>The amounts are the selling price. Nothing is added.</span>}
            <div className={t.upLine}>
              <b>Selling price per {num(f.per_set) ? `set of ${num(f.per_set)}` : 'piece'}{num(f.moq) ? `, ${num(f.moq)} pieces or more` : ''}</b>
              {waiting ? <span className={t.muted}>Enter a percentage</span> : <b className={t.big}>{formatINR(m.total)}</b>}
            </div>
          </div>

          {upholstered && <label className={t.check}><input type="checkbox" checked={f.includes.includes('fabric')} onChange={e => edit({ includes: e.target.checked ? [...f.includes, 'fabric'] : f.includes.filter(x => x !== 'fabric') })} /> The upholstery amounts include the fabric</label>}
          <label className={t.field}><span className="boe-input-label">Note (anything special)</span><textarea className="boe-input" rows={2} value={f.notes} maxLength={2000} onChange={e => edit({ notes: e.target.value })} /></label>

          {it.issues.length > 0 && <div className="boe-callout boe-callout-warning" role="alert"><div><span className="boe-callout-title">Fix these first</span><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{it.issues.map(x => <li key={x}>{x}</li>)}</ul></div></div>}
          {it.error && <div className="boe-callout boe-callout-error" role="alert">{it.error}</div>}
          <div className={t.row}>
            <button type="button" className="boe-btn boe-btn-primary" disabled={it.busy || waiting} onClick={onSubmit}>{it.busy ? 'Saving…' : 'Submit this product'}</button>
            <button type="button" className="boe-btn boe-btn-secondary" disabled={it.busy} onClick={onLater}>Leave for later</button>
          </div>
        </div>
      </section>
    </div>
  )
}

'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Trash2, X } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { errorMessage } from '@/lib/inventory/errors'
import { discardUploads, imageUrl, uploadImage } from '@/lib/inventory/images'
import {
  CODE_RE, FABRIC_BUCKET, FABRIC_KEY, FABRIC_USES, MAX_SHADES_PER_ADD, addShades, changeShades, codeFromFileName, fabricEventsKey,
  fetchFabricEvents, rateSummary, removeCatalog, rupees, saveCatalog, setRates, shadeRate, updateShade,
  type FabricCatalog, type FabricEvent, type FabricShade, type FabricUse, type RateMode, type ShadeRow,
} from '@/lib/inventory/fabrics'
import { COLOURS_PER_CALL } from '@/lib/inventory/fabricColours'
import { nameColours } from '@/lib/inventory/fabricColoursApi'
import { Notice, Sheet } from './parts'
import s from './inventory.module.css'
import f from './fabrics.module.css'

type Supabase = ReturnType<typeof createClient>

const wholeRupees = (v: string): number | null => {
  const t = v.trim()
  if (!/^\d{1,7}$/.test(t)) return null
  const n = Number(t)
  return n <= 1_000_000 ? n : null
}

function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: FABRIC_KEY })
}

// ── New or edit a catalog ───────────────────────────────────────────────

export function CatalogSheet({ supabase, catalog, onClose, onSaved, onRemoved }: {
  supabase: Supabase; catalog: FabricCatalog | null; onClose: () => void; onSaved: (id: string) => void; onRemoved?: () => void
}) {
  const refresh = useRefresh()
  const [name, setName] = useState(catalog?.name ?? '')
  const [type, setType] = useState(catalog?.fabric_type ?? '')
  // A new catalog starts with no choice, so the person decides it (owner, 15 Dec 2026).
  const [useFor, setUseFor] = useState<FabricUse | null>(catalog?.use_for ?? null)
  const [supplier, setSupplier] = useState(catalog?.supplier ?? '')
  const [details, setDetails] = useState(catalog?.details ?? '')
  const [rate, setRate] = useState(catalog ? String(catalog.rate) : '')
  const [martindale, setMartindale] = useState(catalog?.martindale ?? '')
  const [gsm, setGsm] = useState(catalog?.gsm ?? '')
  const [width, setWidth] = useState(catalog?.width ?? '')
  const [weave, setWeave] = useState(catalog?.weave ?? '')
  const [care, setCare] = useState(catalog?.care ?? '')
  const [shown, setShown] = useState(catalog?.shown_to_sales ?? false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const r = wholeRupees(rate)
  const ok = name.trim().length > 0 && r !== null && useFor !== null && martindale.trim() !== '' && care.trim() !== ''

  const save = async () => {
    if (!ok || busy) return
    setBusy(true); setErr('')
    try {
      const id = await saveCatalog(supabase, catalog?.id ?? null, { name: name.trim(), use_for: useFor!, fabric_type: type, supplier, details, martindale, gsm, width, weave, care, rate: r!, shown_to_sales: shown })
      await refresh()
      onSaved(id)
    } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }
  const remove = async () => {
    if (!catalog || busy || !window.confirm(`Remove ${catalog.name}? Sales will no longer see it. Quotations that used it keep their fabric.`)) return
    setBusy(true); setErr('')
    try { await removeCatalog(supabase, catalog.id); await refresh(); onRemoved?.() } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }

  return (
    <Sheet title={catalog ? 'Edit catalog' : 'New catalog'} onClose={onClose} busy={busy} wide="extra"
      footer={<>
        {catalog && <button type="button" className={`${s.btn} ${s.btnDanger} ${f.catRemove}`} onClick={remove} disabled={busy}><Trash2 size={16} /> Remove</button>}
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!ok || busy}>{busy ? 'Saving…' : catalog ? 'Save' : 'Create catalog'}</button>
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      <div className={f.editForm}>
        <div className={`${f.editRow} ${f.editTop}`}>
          <label className={s.field}><span className={s.label}>Catalog name<span className={s.req}>*</span></span>
            <input className={s.input} value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="e.g. Berlin Velvet" /></label>
          <label className={s.field}><span className={s.label}>Type</span>
            <input className={s.input} value={type} maxLength={60} onChange={e => setType(e.target.value)} placeholder="Velvet, linen, bouclé…" /></label>
          <label className={s.field}><span className={s.label}>Supplier</span>
            <input className={s.input} value={supplier} maxLength={120} onChange={e => setSupplier(e.target.value)} /></label>
        </div>
        <div className={`${f.editRow} ${f.editUse}`}>
          <div className={s.field}>
            <span className={s.label} id="fabric-use-label">Used for<span className={s.req}>*</span></span>
            <div className={s.seg} role="group" aria-labelledby="fabric-use-label">
              {FABRIC_USES.map(u => (
                <button key={u.value} type="button" className={`${s.segBtn}${useFor === u.value ? ` ${s.segOn}` : ''}`}
                  aria-pressed={useFor === u.value} onClick={() => setUseFor(u.value)}>{u.label}</button>
              ))}
            </div>
          </div>
          <label className={s.field}><span className={s.label}>Rate per metre<span className={s.req}>*</span> <span className={s.hint}>{catalog?.lowest_rate != null ? '(set by the owner)' : '(before GST)'}</span></span>
            <span className={s.adorn}><span className={s.adornLead}>₹</span>
              <input className={`${s.input}${rate && r === null ? ` ${s.invalid}` : ''}`} inputMode="numeric" value={rate} disabled={catalog?.lowest_rate != null} onChange={e => setRate(e.target.value)} placeholder="650" /></span></label>
        </div>
        <div className={`${f.editRow} ${f.editSpec}`}>
          <label className={s.field}><span className={s.label}>Martindale rub count<span className={s.req}>*</span></span>
            <input className={s.input} value={martindale} maxLength={40} onChange={e => setMartindale(e.target.value)} placeholder="Over 75,000 rubs" /></label>
          <label className={s.field}><span className={s.label}>Weight</span>
            <input className={s.input} value={gsm} maxLength={40} onChange={e => setGsm(e.target.value)} placeholder="400 GSM" /></label>
          <label className={s.field}><span className={s.label}>Width</span>
            <input className={s.input} value={width} maxLength={40} onChange={e => setWidth(e.target.value)} placeholder="54 in (137 cm)" /></label>
          <label className={s.field}><span className={s.label}>Weave</span>
            <input className={s.input} value={weave} maxLength={60} onChange={e => setWeave(e.target.value)} placeholder="Herringbone" /></label>
        </div>
        <div className={`${f.editRow} ${f.editText}`}>
          <label className={s.field}><span className={s.label}>Care and maintenance<span className={s.req}>*</span> <span className={s.hint}>(one per line)</span></span>
            <textarea className={s.textarea} value={care} maxLength={1000} rows={5} onChange={e => setCare(e.target.value)} /></label>
          <label className={s.field}><span className={s.label}>Details</span>
            <textarea className={s.textarea} value={details} maxLength={500} onChange={e => setDetails(e.target.value)} placeholder="Anything else sales should know" /></label>
        </div>
      </div>
      {catalog?.verified_at ? (
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="checkbox" checked={shown} onChange={e => setShown(e.target.checked)} style={{ marginTop: 3 }} />
          <span><b>Show to sales</b><br /><span className={s.hint}>Untick to hide this catalog from sales.</span></span>
        </label>
      ) : <span className={s.hint}>Sales cannot see this catalog until the owner verifies it.</span>}
    </Sheet>
  )
}

// ── Change rates ────────────────────────────────────────────────────────

function eventText(e: FabricEvent): string | null {
  const d = e.detail as { scope?: string; mode?: string; value?: number; from?: number; to?: number; shades?: number; codes?: string[]; include_own?: boolean }
  if (e.kind === 'catalog_created') return `catalog added at ${rupees(Number((e.detail as { rate?: number }).rate ?? 0))}`
  if (e.kind !== 'rates_changed') return null
  const codes = (d.codes ?? []).join(', ')
  if (d.scope === 'catalog') {
    const base = d.from !== d.to ? `whole catalog ${rupees(d.from ?? 0)} → ${rupees(d.to ?? 0)}` : 'whole catalog'
    if (d.mode === 'clear') return 'every shade back to the catalog rate'
    return d.shades ? `${base}, and ${d.shades} own rate${d.shades === 1 ? '' : 's'} ${d.mode === 'set' ? 'cleared' : `moved ${d.value}%`}` : base
  }
  if (d.mode === 'clear') return `${codes} back to the catalog rate`
  return d.mode === 'set' ? `${codes} set to ${rupees(d.value ?? 0)}` : `${codes} moved ${d.value}%`
}

export function RateSheet({ supabase, catalog, shades, selected, onClose, onDone }: {
  supabase: Supabase; catalog: FabricCatalog; shades: FabricShade[]; selected: string[]; onClose: () => void; onDone: () => void
}) {
  const refresh = useRefresh()
  const [scope, setScope] = useState<'whole' | 'picked'>(selected.length ? 'picked' : 'whole')
  const [mode, setMode] = useState<RateMode>('set')
  const [value, setValue] = useState('')
  const [includeOwn, setIncludeOwn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const history = useQuery({ queryKey: fabricEventsKey(catalog.id), queryFn: () => fetchFabricEvents(supabase, catalog.id), staleTime: 30_000 })

  const ownCount = shades.filter(x => x.own_rate !== null).length
  const pctVal = /^-?\d{1,3}(\.\d{1,2})?$/.test(value.trim()) ? Number(value) : null
  const num = mode === 'set' ? wholeRupees(value) : mode === 'percent' ? (pctVal !== null && pctVal >= -90 && pctVal <= 500 && pctVal !== 0 ? pctVal : null) : 0
  const change = { shadeIds: scope === 'whole' ? null : selected, mode, value: num ?? 0, includeOwn: scope === 'whole' && includeOwn }
  const plan = num === null ? null : rateSummary(catalog, shades, change)
  const pickedCodes = shades.filter(x => selected.includes(x.id)).map(x => x.code)

  const apply = async () => {
    if (num === null || busy) return
    setBusy(true); setErr('')
    try { await setRates(supabase, catalog.id, change); await refresh(); onDone() } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }

  return (
    <Sheet title="Change selling price" subtitle={`${catalog.name} · now ${rupees(catalog.rate)} / metre`} onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={apply} disabled={num === null || busy || !plan?.changed && scope === 'picked'}>
          {busy ? 'Saving…' : plan ? `Apply to ${scope === 'whole' ? 'the catalog' : `${selected.length} shade${selected.length === 1 ? '' : 's'}`}` : 'Apply'}
        </button>
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend className={s.label} style={{ marginBottom: 8 }}>Which shades</legend>
        <label className={`${f.choice}${scope === 'whole' ? ` ${f.choiceOn}` : ''}`}>
          <input type="radio" name="rate-scope" checked={scope === 'whole'} onChange={() => setScope('whole')} />
          <span><b>The whole catalog</b><br /><span className={s.hint}>all {shades.length} shades</span></span>
        </label>
        {selected.length > 0 && (
          <label className={`${f.choice}${scope === 'picked' ? ` ${f.choiceOn}` : ''}`}>
            <input type="radio" name="rate-scope" checked={scope === 'picked'} onChange={() => setScope('picked')} />
            <span><b>Only the {selected.length} selected</b><br /><span className={s.hint}>{pickedCodes.slice(0, 8).join(', ')}{pickedCodes.length > 8 ? '…' : ''} get their own rate</span></span>
          </label>
        )}
      </fieldset>
      <div className={s.seg} role="group" aria-label="How">
        <button type="button" className={`${s.segBtn}${mode === 'set' ? ` ${s.segOn}` : ''}`} aria-pressed={mode === 'set'} onClick={() => setMode('set')}>Set a price</button>
        <button type="button" className={`${s.segBtn}${mode === 'percent' ? ` ${s.segOn}` : ''}`} aria-pressed={mode === 'percent'} onClick={() => setMode('percent')}>By %</button>
        <button type="button" className={`${s.segBtn}${mode === 'clear' ? ` ${s.segOn}` : ''}`} aria-pressed={mode === 'clear'} onClick={() => setMode('clear')}>Catalog rate</button>
      </div>
      {mode === 'set' && (
        <label className={s.field}><span className={s.label}>New selling price per metre</span>
          <span className={s.adorn}><span className={s.adornLead}>₹</span>
            <input className={s.input} inputMode="numeric" value={value} onChange={e => setValue(e.target.value)} placeholder={String(catalog.rate)} autoFocus /></span></label>
      )}
      {mode === 'percent' && (
        <label className={s.field}><span className={s.label}>Raise (or lower with a minus) by</span>
          <span className={s.adorn}><input className={s.input} inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder="10 or -5" autoFocus /></span>
          <span className={s.hint}>Rounded to whole rupees. From -90 to 500.</span></label>
      )}
      {mode === 'clear' && <p className={s.hint} style={{ margin: 0 }}>{scope === 'whole' ? 'Every shade with its own rate goes back to the catalog rate.' : 'The selected shades go back to the catalog rate.'}</p>}
      {scope === 'whole' && mode !== 'clear' && ownCount > 0 && (
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="checkbox" checked={includeOwn} onChange={e => setIncludeOwn(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Also {mode === 'set' ? 'move' : 'change'} the <b>{ownCount} shade{ownCount === 1 ? '' : 's'} with their own rate</b>
            <br /><span className={s.hint}>{mode === 'set' ? 'They then take the new catalog rate.' : 'By the same percent.'} Leave it off to keep their rates.</span></span>
        </label>
      )}
      {plan && (
        <div className={f.plan} aria-live="polite">
          <b>What will change</b>
          {scope === 'whole' && plan.catalogRate !== catalog.rate && <span>Catalog rate {rupees(catalog.rate)} → <b>{rupees(plan.catalogRate)}</b></span>}
          {plan.moves.map(m => <span key={`${m.from}-${m.to}`}>{m.count} shade{m.count === 1 ? '' : 's'}: {rupees(m.from)} → <b>{rupees(m.to)}</b></span>)}
          {plan.changed === 0 && <span>No shade changes rate.</span>}
          {plan.kept > 0 && plan.changed > 0 && <span className={s.hint}>{plan.kept} shade{plan.kept === 1 ? ' keeps its' : 's keep their'} rate</span>}
          <span className={s.hint}>Quotations already made keep their rate. New picks use the new rate.</span>
        </div>
      )}
      <div className={f.history}>
        <b style={{ color: '#303536' }}>Selling price history</b>
        {history.isLoading && <span>Loading…</span>}
        {(history.data ?? []).flatMap(e => { const t = eventText(e); return t ? [{ e, t }] : [] }).slice(0, 8).map(({ e, t }) => (
          <span key={e.id}>{new Date(e.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })} · {e.actor_name ?? 'Someone'} · {t}</span>
        ))}
      </div>
    </Sheet>
  )
}

// ── Add shades in bulk ──────────────────────────────────────────────────

type Draft = { key: string; file: File; preview: string; code: string; colour: string; rate: string; replace: boolean }

/** Photos that come ready with their codes (Fabric Catalog Images). A code already in the catalog keeps its photo unless ticked. */
export type ReadyShade = { file: File; code: string; colour: string }

export function AddShadesSheet({ supabase, userId, catalog, shades, ready, onClose, onDone }: {
  supabase: Supabase; userId: string; catalog: FabricCatalog; shades: FabricShade[]; ready?: readonly ReadyShade[]
  onClose: () => void; onDone: (msg: string, saved: File[]) => void
}) {
  const refresh = useRefresh()
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Draft[]>(() => (ready ?? []).map(x => ({ ...x, key: crypto.randomUUID(), preview: '', rate: '', replace: false })))
  const [over, setOver] = useState(false)
  const [paste, setPaste] = useState<string | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  // Rows whose colour the AI is naming now (owner, 15 Dec 2026). A colour typed or read from the file name is never replaced.
  const [naming, setNaming] = useState<ReadonlySet<string>>(new Set())
  const urls = useRef<string[]>([])
  useEffect(() => () => { urls.current.forEach(u => URL.revokeObjectURL(u)) }, [])

  const nameMissing = async (list: readonly Draft[]) => {
    const todo = list.filter(x => !x.colour.trim())
    if (!todo.length) return
    const keys = todo.map(x => x.key)
    setNaming(n => new Set([...n, ...keys]))
    setErr('')
    try {
      for (let i = 0; i < todo.length; i += COLOURS_PER_CALL) {
        const part = todo.slice(i, i + COLOURS_PER_CALL)
        const names = await nameColours(supabase, part.map(x => x.file))
        const byKey = new Map(part.map((x, k) => [x.key, names[k]]))
        setRows(r => r.map(x => byKey.get(x.key) && !x.colour.trim() ? { ...x, colour: byKey.get(x.key)! } : x))
        setNaming(n => new Set([...n].filter(k => !byKey.has(k))))
      }
    } catch (e) {
      setErr(`Colours could not be named: ${errorMessage(e)} Type them, or press Name colours with AI again.`)
    } finally {
      setNaming(n => new Set([...n].filter(k => !keys.includes(k))))
    }
  }

  // Ready photos get their pictures and colour names once the sheet is open.
  useEffect(() => {
    if (!ready?.length) return
    const t = setTimeout(() => {
      const made = rows.map(x => { const preview = URL.createObjectURL(x.file); urls.current.push(preview); return [x.key, preview] as const })
      const byKey = new Map(made)
      setRows(r => r.map(x => ({ ...x, preview: byKey.get(x.key) ?? x.preview })))
      void nameMissing(rows)
    }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the photos it opened with
  }, [])

  const existing = useMemo(() => new Map(shades.map(x => [x.code.toUpperCase(), x])), [shades])
  const add = (files: FileList | File[]) => {
    const next = [...files].filter(file => file.type.startsWith('image/')).map(file => {
      const read = codeFromFileName(file.name)
      const preview = URL.createObjectURL(file)
      urls.current.push(preview)
      return { key: crypto.randomUUID(), file, preview, code: read?.code ?? '', colour: read?.colour ?? '', rate: '', replace: true }
    })
    const room = Math.max(0, MAX_SHADES_PER_ADD - rows.length)
    setRows(r => [...r, ...next].slice(0, MAX_SHADES_PER_ADD))
    void nameMissing(next.slice(0, room))
  }
  const set = (key: string, patch: Partial<Draft>) => setRows(r => r.map(x => x.key === key ? { ...x, ...patch } : x))

  const checked = rows.map(x => {
    const code = x.code.trim()
    const dup = rows.filter(y => y.code.trim().toUpperCase() === code.toUpperCase()).length > 1
    const exists = existing.get(code.toUpperCase())
    const rateBad = x.rate.trim() !== '' && wholeRupees(x.rate) === null
    const bad = !code ? 'The file name is not a code. Type it.' : !CODE_RE.test(code) ? 'Letters, numbers, space, dot, dash or slash only.'
      : dup ? `${code} is in this list twice.` : rateBad ? 'The rate must be whole rupees.' : ''
    return { x, bad, exists }
  })
  const badCount = checked.filter(c => c.bad).length
  const replacing = checked.filter(c => !c.bad && c.exists && c.x.replace).length
  const skipped = checked.filter(c => !c.bad && c.exists && !c.x.replace).length
  const adding = checked.filter(c => !c.bad && !c.exists).length

  const applyPaste = () => {
    const byCode = new Map<string, { colour: string; rate: string }>()
    for (const line of (paste ?? '').split(/\r?\n/)) {
      const [code, colour = '', rate = ''] = line.split('\t').map(t => t.trim())
      if (code) byCode.set(code.toUpperCase(), { colour, rate: rate.replace(/[₹,\s]/g, '') })
    }
    setRows(r => r.map(x => { const p = byCode.get(x.code.trim().toUpperCase()); return p ? { ...x, colour: p.colour || x.colour, rate: p.rate || x.rate } : x }))
    setPaste(null)
  }

  const save = async () => {
    if (busy || badCount || naming.size || !(adding + replacing)) return
    setErr('')
    const go = checked.filter(c => !c.bad && (!c.exists || c.x.replace)).map(c => c.x)
    const uploaded: string[] = []
    try {
      const out: ShadeRow[] = []
      for (const [i, x] of go.entries()) {
        setBusy(`Uploading photo ${i + 1} of ${go.length}…`)
        const path = await uploadImage(supabase, userId, x.file, FABRIC_BUCKET)
        uploaded.push(path)
        const row: ShadeRow = { code: x.code.trim(), colour: x.colour.trim(), photo_path: path, replace: ready ? existing.has(x.code.trim().toUpperCase()) : true }
        if (x.rate.trim()) row.own_rate = wholeRupees(x.rate)
        out.push(row)
      }
      setBusy('Saving…')
      const res = await addShades(supabase, catalog.id, out)
      await refresh()
      onDone(`${res.added} shade${res.added === 1 ? '' : 's'} added${res.replaced ? `, ${res.replaced} photo${res.replaced === 1 ? '' : 's'} replaced` : ''}.`, go.map(x => x.file))
    } catch (e) {
      await discardUploads(supabase, uploaded, FABRIC_BUCKET)
      setErr(errorMessage(e)); setBusy('')
    }
  }

  const label = `Add ${adding} shade${adding === 1 ? '' : 's'}${replacing ? `, replace ${replacing} photo${replacing === 1 ? '' : 's'}` : ''}`
  return (
    <Sheet title={`Add shades to ${catalog.name}`} subtitle={ready ? 'The pictures you ticked. Colours are named by AI: check them' : 'Name each photo with its code (F18.jpg) and the code fills itself'} onClose={onClose} busy={!!busy} wide
      footer={<>
        <button type="button" className={s.btn} onClick={onClose} disabled={!!busy}>Cancel</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!!busy || naming.size > 0 || badCount > 0 || adding + replacing === 0}>{busy || (naming.size ? `Naming ${naming.size} colour${naming.size === 1 ? '' : 's'}…` : label)}</button>
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={e => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      {!ready && <button type="button" className={`${f.drop}${over ? ` ${f.dropOn}` : ''}`} onClick={() => fileRef.current?.click()}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
        <ImagePlus size={26} aria-hidden="true" color="#B9472E" />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2, textAlign: 'left' }}>
          <b>{rows.length ? `${rows.length} photo${rows.length === 1 ? '' : 's'} read · add more` : 'Choose or drop all the shade photos'}</b>
          <span className={s.hint}>Up to {MAX_SHADES_PER_ADD} at once. Each is resized to a JPEG on this device before upload. Colours are named by AI: check them.</span>
        </span>
      </button>}
      {rows.length > 0 && (paste === null
        ? <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <button type="button" className={s.linkBtn} onClick={() => setPaste('')}>Paste colours and rates from Excel</button>
            {naming.size === 0 && rows.some(x => !x.colour.trim()) && (
              <button type="button" className={s.linkBtn} onClick={() => void nameMissing(rows)}>Name colours with AI</button>
            )}
          </div>
        : <div className={s.field}>
            <span className={s.label}>Paste three columns: Code, Colour, Rate</span>
            <textarea className={s.textarea} value={paste} onChange={e => setPaste(e.target.value)} placeholder={'F17\tCherry\t\nF18\tEmerald\t720'} autoFocus />
            <span className={s.hint}>Rows match the photos by code. A rate left empty takes the catalog rate ({rupees(catalog.rate)}).</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className={`${s.btn} ${s.btnSm} ${s.btnDark}`} onClick={applyPaste}>Fill in</button>
              <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => setPaste(null)}>Cancel</button>
            </div>
          </div>)}
      {rows.length > 0 && (
        <div className={f.counts}>
          <span className={`${f.pill} ${f.pillLive}`}>{adding} new</span>
          {replacing + skipped > 0 && <span className={`${f.pill} ${f.pillOwn}`}>{replacing + skipped} already in the catalog</span>}
          {badCount > 0 && <span className={f.pill} style={{ background: '#FBE9EC', color: '#A12438' }}>{badCount} need{badCount === 1 ? 's' : ''} a fix</span>}
        </div>
      )}
      <div className={f.rows}>
        {[...checked].sort((a, b) => Number(!!b.bad) - Number(!!a.bad) || Number(!!b.exists) - Number(!!a.exists)).map(({ x, bad, exists }) => (
          <div key={x.key} className={`${f.row}${bad ? ` ${f.rowBad}` : exists ? ` ${f.rowWarn}` : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={f.rowThumb} src={x.preview || undefined} alt="" />
            <div className={f.rowFields}>
              <input className={f.rowInput} aria-label={`Code for ${x.file.name}`} value={x.code} maxLength={40} placeholder="Code" onChange={e => set(x.key, { code: e.target.value })} />
              <input className={f.rowInput} aria-label={`Colour for ${x.file.name}`} value={x.colour} maxLength={60} placeholder={naming.has(x.key) ? 'Naming colour…' : 'Colour (optional)'} onChange={e => set(x.key, { colour: e.target.value })} />
              <input className={f.rowInput} aria-label={`Own rate for ${x.file.name}`} value={x.rate} inputMode="numeric" placeholder={`₹${catalog.rate}`} onChange={e => set(x.key, { rate: e.target.value })} />
              <button type="button" className={s.iconBtn} style={{ width: 40, height: 40 }} aria-label={`Leave out ${x.file.name}`} onClick={() => setRows(r => r.filter(y => y.key !== x.key))}><X size={16} /></button>
              <span className={`${f.rowMsg} ${bad ? f.msgBad : exists ? f.msgWarn : f.msgOk}`}>
                {bad || (exists
                  ? <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={x.replace} onChange={e => set(x.key, { replace: e.target.checked })} /> {exists.code} exists: replace its photo</label>
                  : `New shade · ${x.file.name}`)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}

// ── One shade ───────────────────────────────────────────────────────────

export function ShadeSheet({ supabase, userId, catalog, shade, onClose, onDone }: {
  supabase: Supabase; userId: string; catalog: FabricCatalog; shade: FabricShade; onClose: () => void; onDone: (msg: string) => void
}) {
  const refresh = useRefresh()
  const fileRef = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState(shade.code)
  const [colour, setColour] = useState(shade.colour ?? '')
  const [rate, setRate] = useState(shade.own_rate === null ? '' : String(shade.own_rate))
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.preview) }, [photo])
  const r = rate.trim() === '' ? null : wholeRupees(rate)
  const priced = catalog.lowest_rate !== null || shade.own_lowest_rate !== null
  const ok = CODE_RE.test(code.trim()) && (rate.trim() === '' || r !== null)

  const run = async (job: () => Promise<unknown>, msg: string) => {
    setBusy(true); setErr('')
    try { await job(); await refresh(); onDone(msg) } catch (e) { setErr(errorMessage(e)); setBusy(false) }
  }
  const save = () => run(async () => {
    let path: string | undefined
    if (photo) path = await uploadImage(supabase, userId, photo.file, FABRIC_BUCKET)
    try {
      await updateShade(supabase, shade.id, { code: code.trim(), colour: colour.trim(), ...(path ? { photo_path: path } : {}) })
    } catch (e) { if (path) await discardUploads(supabase, [path], FABRIC_BUCKET); throw e }
    if (r !== shade.own_rate) await setRates(supabase, catalog.id, { shadeIds: [shade.id], mode: r === null ? 'clear' : 'set', value: r ?? 0, includeOwn: false })
  }, `${code.trim()} saved.`)

  return (
    <Sheet title={`${catalog.name} · ${shade.code}`} subtitle={`${rupees(shadeRate(shade, catalog))} / metre${shade.own_rate === null ? ' (catalog rate)' : ' (own rate)'}`} onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className={`${s.btn} ${s.btnDanger}`} disabled={busy}
          onClick={() => window.confirm(`Remove ${shade.code}? Sales will no longer see it.`) && run(() => changeShades(supabase, catalog.id, [shade.id], 'remove'), `${shade.code} removed.`)}><Trash2 size={16} /> Remove</button>
        <button type="button" className={s.btn} disabled={busy}
          onClick={() => run(() => changeShades(supabase, catalog.id, [shade.id], shade.shown_to_sales ? 'hide' : 'show'), `${shade.code} ${shade.shown_to_sales ? 'hidden from' : 'shown to'} sales.`)}>
          {shade.shown_to_sales ? 'Hide from sales' : 'Show to sales'}</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={save} disabled={!ok || busy}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      {err && <Notice kind="err">{err}</Notice>}
      <div className={f.swatch} style={{ borderRadius: 12, overflow: 'hidden', maxWidth: 260 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo?.preview ?? imageUrl(supabase, shade.photo_path, FABRIC_BUCKET)} alt={`${shade.code} photo`} />
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { const file = e.target.files?.[0]; if (file) setPhoto({ file, preview: URL.createObjectURL(file) }); e.target.value = '' }} />
      <button type="button" className={`${s.btn} ${s.btnSm}`} style={{ alignSelf: 'flex-start' }} onClick={() => fileRef.current?.click()}><ImagePlus size={15} /> Replace photo</button>
      <div className={s.grid2}>
        <label className={s.field}><span className={s.label}>Code<span className={s.req}>*</span></span>
          <input className={s.input} value={code} maxLength={40} onChange={e => setCode(e.target.value)} /></label>
        <label className={s.field}><span className={s.label}>Colour</span>
          <input className={s.input} value={colour} maxLength={60} onChange={e => setColour(e.target.value)} /></label>
      </div>
      <label className={s.field}><span className={s.label}>Own selling price per metre</span>
        <span className={s.adorn}><span className={s.adornLead}>₹</span>
          <input className={`${s.input}${rate && r === null ? ` ${s.invalid}` : ''}`} inputMode="numeric" value={rate} disabled={priced} onChange={e => setRate(e.target.value)} placeholder={`${catalog.rate} (catalog rate)`} /></span>
        <span className={s.hint}>{priced ? 'Set by the owner. It cannot be changed here.' : 'Leave empty to take the catalog rate.'}</span></label>
    </Sheet>
  )
}

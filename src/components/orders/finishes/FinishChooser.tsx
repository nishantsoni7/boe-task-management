'use client'

// Choosing the shade of one finish: BOE's standard shades by picture, our fabric (library or stock, the quotation's own pickers) or a photo
// with a name. Every picture is copied under this PI, so a later change in a library never changes what the client approved.

import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, ImagePlus, Palette, Plus, Truck, Warehouse, type LucideIcon } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { toJpeg } from '@/lib/inventory/images'
import { standardPictureUrl } from '@/lib/finishes/pictureUrl'
import { FabricPicker } from '@/components/quotations/FabricPicker'
import { StockPicker } from '@/components/quotations/StockPicker'
import { StockMetres } from '@/components/quotations/ChoicesPanel'
import { FINISH_TYPES, FINISH_TYPE_HINT, FINISH_TYPE_LABEL, MATERIAL_LABEL, SOURCE_LABEL, hasChair, type FinishOption, type FinishType, type Material } from '@/lib/orders/finishApprovals'
import { readStandards, standardsKey, storeFinishFile, type StandardFinish } from '@/lib/orders/finishApprovalsApi'
import { FabricCatalogs } from './FabricCatalogs'
import { ChairPreview, noSave } from './ChairPreview'
import { cx, Dialog, letterOf, Shade, TickBadge } from './parts'
import s from './finishes.module.css'

type Tab = 'standard' | 'stock' | 'own'
const FULL_UP = 'The client can choose from 3 options at most. Take one out first.'

export function FinishChooser({ submissionId, seq, material, forWhat, pieces, metres, options, sends, received = false, onChange, urls, onUrl, refused, max = 3 }: {
  submissionId: string; seq: string; material: Material; forWhat: string; pieces: number; metres?: number | null
  options: FinishOption[]; /** `sends` comes only when it changes. */ onChange: (next: FinishOption[], sends?: boolean) => void
  /** The client sends this fabric. Left out where that cannot be marked. */
  sends?: boolean; /** It has arrived, so BOE can no longer be the one who supplies it. */ received?: boolean
  urls: Readonly<Record<string, string>>; onUrl: (path: string, url: string) => void
  /** The shade the client said no to. */
  refused?: FinishOption | null
  max?: 1 | 3
}) {
  const supabase = useMemo(() => createClient(), [])
  const fabric = material === 'fabric'
  const [tab, setTab] = useState<Tab>(sends ? 'own' : options[0]?.source === 'stock' ? 'stock' : options[0]?.source === 'custom' || options[0]?.source === 'client' ? 'own' : 'standard')
  /** Something is chosen and another is being picked: one more option, or one in its place. */
  const [open, setOpen] = useState<'add' | 'change' | null>(null)
  const [known, setKnown] = useState(false)
  /** The client's fabric, kept while another card is looked at. */
  const theirs = useRef<FinishOption[]>([])
  const [picking, setPicking] = useState<{ catId: string; shadeId?: string } | 'stock' | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [own, setOwn] = useState<{ name: string; code: string; file: File | null }>({ name: '', code: '', file: null })
  const file = useRef<HTMLInputElement>(null)
  const missing = useRef<HTMLInputElement>(null)
  const [missingAt, setMissingAt] = useState(0)
  const standardsQ = useQuery({ queryKey: standardsKey, queryFn: () => readStandards(supabase), staleTime: 60_000, enabled: !fabric })
  const [type, setType] = useState<FinishType | null>(null)
  const [chair, setChair] = useState<StandardFinish | null>(null)
  const needle = q.trim().toLowerCase()
  const ours = (standardsQ.data ?? []).filter(x => x.is_active && x.material === material)
  const types = FINISH_TYPES.filter(t => ours.some(x => x.finish_type === t))
  const standards = ours.filter(x => (!type || x.finish_type === type) && `${x.name} ${x.code}`.toLowerCase().includes(needle))

  const upload = async (f: Blob): Promise<string> => {
    const path = await storeFinishFile(submissionId, seq, f)
    onUrl(path, URL.createObjectURL(f))
    return path
  }
  const same = (a: FinishOption, b: { name: string; code?: string | null }) => a.name === b.name && (a.code ?? '') === (b.code ?? '')
  // With two or more, a new pick is always one more: it never takes the others' place.
  const more = max === 3 && options.length > 0 && (open === 'add' || options.length > 1)
  const full = more && options.length >= 3
  const add = (o: FinishOption) => {
    setOpen(null)
    if (options.some(x => same(x, o))) return
    onChange(more ? [...options, o] : [o], sends !== undefined && o.source === 'client' ? true : undefined)
  }
  const choose = (k: Tab) => {
    setErr(''); setTab(k)
    if (!fabric) { setOpen(k === 'own' && options.length ? 'change' : null); return }
    if (k === 'own') {
      const next = options.length ? options : theirs.current
      if (sends === false || next !== options) onChange(next, sends === false ? true : undefined)
      setOpen(sends === undefined && next.length && next[0].source !== 'client' ? 'change' : null)
      return
    }
    const next = options.filter(o => o.source !== 'client')
    if (next.length < options.length) theirs.current = options.filter(o => o.source === 'client')
    if (sends || next.length < options.length) onChange(next, sends ? false : undefined)
    setOpen(next.length ? 'change' : null)
    if (next.length >= 3) setErr(FULL_UP)
    else if (k === 'stock') setPicking('stock')
  }
  const work = async (key: string, run: () => Promise<void>) => {
    setBusy(key); setErr('')
    try { await run() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.') } finally { setBusy(null) }
  }
  const pickStandard = (x: StandardFinish) => {
    const at = options.findIndex(o => o.source === 'standard' && same(o, x))
    if (at >= 0) { onChange(options.filter((_, n) => n !== at)); return }
    if (full) { setErr(FULL_UP); return }
    void work(x.id, async () => {
      const res = await fetch(standardPictureUrl(x, 'copy'))
      if (!res.ok) throw new Error('The photo of this shade could not be read. Please try again.')
      add({ source: 'standard', name: x.name, code: x.code, image_path: await upload(await res.blob()), ...(x.finish_type ? { finish: x.finish_type } : {}) })
    })
  }
  const addOwn = () => void work('own', async () => {
    const path = await upload(await toJpeg(own.file!))
    add({ source: fabric ? 'client' : 'custom', name: own.name.trim(), image_path: path, ...(own.code.trim() ? { code: own.code.trim() } : {}) })
    setOwn({ name: '', code: '', file: null })
  })

  const cards: [Tab, LucideIcon, string, string][] = fabric
    ? [['standard', BookOpen, 'Fabric Library', 'BOE buys it'], ['stock', Warehouse, 'In stock', 'Already in our store'], ['own', Truck, 'Client sends it', sends === undefined ? 'Add its photo and name' : 'Can be chosen later']]
    : [['standard', Palette, 'BOE standard', 'Ready shades'], ['own', ImagePlus, 'Custom', 'Add a photo and name']]
  const grid = tab === 'standard' && !fabric
  const canChange = options.length === 1 && !grid
  const picksNow = !full && (options.length === 0 || open !== null)
  const waits = tab === 'own' && !options.length && sends !== undefined && !known
  return (
    <>
      <div className={s.srcs} role="group" aria-label="Where it comes from">
        {cards.map(([k, Icon, t, d]) => <button key={k} type="button" aria-pressed={tab === k} className={cx(s.src, tab === k && s.srcOn)} disabled={!!busy || received && !!sends && k !== 'own'} onClick={() => choose(k)}>
          <span className={s.srcIcon}><Icon size={22} aria-hidden /></span><span><b>{t}</b><span className={s.mut}>{d}</span></span></button>)}
      </div>
      {options.length > 0 && <>
          <div className={s.cards}>
            {options.map((o, n) => (
              <div key={`${o.name}${o.code}${n}`} className={s.card}>
                <Shade option={o} urls={urls} />
                <div className={s.cardText}>
                  {letterOf(n, options.length) && <div className={s.mut}>{letterOf(n, options.length)}</div>}
                  <div className={s.name}>{o.name}</div>
                  {o.code && <div>Code <span className={s.code}>{o.code}</span></div>}
                  <div className={s.mut}>{o.finish && `${FINISH_TYPE_LABEL[o.finish]} · `}{o.source === 'library' ? 'Fabric Library' : SOURCE_LABEL[o.source]}{sends && o.source !== 'client' && ' · Client sends it'}{o.ref && <> · <StockMetres stockRef={o.ref} /></>}</div>
                  <div className={s.bar} style={{ gap: 12 }}>
                    {!o.image_path && <button type="button" className={s.link} disabled={!!busy} onClick={() => { setMissingAt(n); missing.current?.click() }}>Add its photo</button>}
                    {canChange && <button type="button" className={s.link} disabled={!!busy} aria-label={`Change ${o.name}`} onClick={() => { setOpen('change'); if (tab === 'stock') setPicking('stock') }}>Change</button>}
                    {(!canChange || sends) && <button type="button" className={s.link} disabled={!!busy} aria-label={`Take out ${o.name}`} onClick={() => { setErr(''); onChange(options.filter((_, k) => k !== n)) }}>Take out</button>}
                  </div>
                </div>
              </div>
            ))}
            {max === 3 && options.length < 3 && <button type="button" aria-pressed={open === 'add'} className={cx(s.addOpt, open === 'add' && s.srcOn)} disabled={!!busy} onClick={() => { setOpen(open === 'add' ? null : 'add'); if (tab === 'stock') setPicking('stock') }}>
              <b><Plus size={17} aria-hidden />Add another option</b><span className={s.mut}>{open === 'add' ? 'Now choose it below' : 'The client picks one, up to 3'}</span></button>}
          </div>
          <input ref={missing} hidden type="file" accept="image/*" onChange={e => {
            const f = e.target.files?.[0]; e.target.value = ''
            if (f) void work('photo', async () => { const p = await upload(await toJpeg(f)); onChange(options.map((o, n) => (n === missingAt ? { ...o, image_path: p } : o))) })
          }} />
      </>}
      {err && <div role="alert" className={s.err}>{err}</div>}
      {busy && <div role="status" className={s.mut}>Adding the picture…</div>}

      {tab === 'standard' && fabric && picksNow && <FabricCatalogs onOpen={setPicking} />}
      {tab === 'stock' && options.length === 0 && <div><button type="button" className={cx(s.btn, s.pri)} disabled={!!busy} onClick={() => setPicking('stock')}>Choose from our stock</button></div>}
      {grid && <>
        <div className={s.filt}><input className={s.in} type="search" aria-label="Search name or code" placeholder="Search name or code" value={q} onChange={e => setQ(e.target.value)} />
          {types.length > 1 && <div className={s.filtTabs} role="group" aria-label="Finish type">
            {[null, ...types].map(t => <button key={t ?? 'all'} type="button" aria-pressed={type === t} className={cx(s.tab, type === t && s.tabOn)} onClick={() => setType(t)}>{t ? FINISH_TYPE_LABEL[t] : 'All'} {t ? ours.filter(x => x.finish_type === t).length : ours.length}</button>)}
          </div>}</div>
        {types.length > 1 && type && <div className={s.mut}>{FINISH_TYPE_HINT[type]}</div>}
        {standardsQ.isError ? <div role="alert" className={s.err}>The standard shades could not be read. <button type="button" className={s.link} onClick={() => void standardsQ.refetch()}>Try again</button></div>
          : standardsQ.isLoading ? <p className={s.mut} role="status">Loading the shades…</p>
            : standards.length === 0 ? <p className={s.mut}>{needle ? 'No shade matches.' : `No standard ${MATERIAL_LABEL[material].toLowerCase()} shades yet. They are added in Stock & Materials, Finishes. You can use Custom meanwhile.`}</p>
              : <div className={s.shades}>
                {standards.map(x => {
                  const on = options.some(o => o.source === 'standard' && same(o, x))
                  return (
                    <div key={x.id}><button type="button" style={{ width: '100%' }} aria-pressed={on} className={cx(s.sw, on && s.swOn)} disabled={!!busy} onClick={() => pickStandard(x)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={standardPictureUrl(x, 'thumb')} alt="" loading="lazy" {...noSave} />
                      {on && <TickBadge />}
                      <span className={s.name}>{x.name}</span>
                      {refused && same(refused, x) && <span style={{ display: 'block', color: '#A12438', fontWeight: 600 }}>Client said no</span>}
                      <span style={{ display: 'block' }}>Code <span className={s.code}>{x.code}</span></span>
                      {x.finish_type && <span className={s.mut} style={{ display: 'block' }}>{FINISH_TYPE_LABEL[x.finish_type]} finish</span>}
                    </button>
                    {hasChair(material) && <button type="button" className={s.link} aria-label={`See ${x.name} on a chair`} onClick={() => setChair(x)}>See on a chair</button>}</div>
                  )
                })}
              </div>}
      </>}
      {waits && <div><div className={s.info}>You can leave it not chosen. It will not hold the order. After saving, update the PI to take its cost off.</div>
        <button type="button" className={s.link} onClick={() => setKnown(true)}>The client has already chosen: add the photo and name</button></div>}
      {tab === 'own' && !waits && picksNow && <>
        <div className={s.known}>
          <button type="button" className={cx(s.btn, !!own.file && s.on)} onClick={() => file.current?.click()}><ImagePlus size={16} aria-hidden />{own.file ? own.file.name.slice(0, 24) : 'Add its photo'}</button>
          <input ref={file} hidden type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setOwn(o => ({ ...o, file: f })) }} />
          <label className={s.field}>{fabric ? 'Fabric name' : 'Shade name'}<input className={s.in} maxLength={200} value={own.name} onChange={e => setOwn(o => ({ ...o, name: e.target.value }))} /></label>
          <label className={s.field}>Code, if any<input className={s.in} maxLength={80} value={own.code} onChange={e => setOwn(o => ({ ...o, code: e.target.value }))} /></label>
        </div>
        <div className={s.bar} style={{ gap: 14 }}><button type="button" className={cx(s.btn, s.pri)} disabled={!!busy || !own.file || !own.name.trim()} onClick={addOwn}>Use this</button><span className={s.mut}>Operations checks it before the client sees it.</span></div>
      </>}

      {chair && <Dialog narrow title={chair.name} sub={[chair.code, chair.finish_type && `${FINISH_TYPE_LABEL[chair.finish_type]} finish`].filter(Boolean).join(' · ')} onClose={() => setChair(null)} foot={<>
        <button type="button" className={s.btn} onClick={() => setChair(null)}>Close</button>
        {!options.some(o => o.source === 'standard' && same(o, chair)) && <button type="button" className={cx(s.btn, s.pri)} disabled={!!busy} onClick={() => { pickStandard(chair); setChair(null) }}>Choose this shade</button>}</>}>
        <div className={s.main}><ChairPreview swatch={standardPictureUrl(chair, 'close')} chair={standardPictureUrl(chair, 'chair')} name={chair.name} material={chair.material} /></div></Dialog>}
      {picking && picking !== 'stock' && <FabricPicker start={picking} forWhat={forWhat} note="The client sees the name, code and photo, never the rate." upload={upload} onClose={() => setPicking(null)}
        onPick={p => { setPicking(null); add({ source: 'library', name: p.name, image_path: p.photo, ...(p.code ? { code: p.code } : {}) }) }} />}
      {picking === 'stock' && <StockPicker forWhat={forWhat} pieces={pieces} metres={metres} upload={upload} onClose={() => { setPicking(null); setOpen(null) }}
        onPick={p => { setPicking(null); add({ source: 'stock', name: p.name, ref: p.ref, ...(p.code ? { code: p.code } : {}), ...(p.photo ? { image_path: p.photo } : {}) }) }} />}
    </>
  )
}

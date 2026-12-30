'use client'

// Any product's finishes: every product on the left, what the open one needs beside it, the shade of the chosen finish on the right.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import {
  FULL, MATERIALS, MATERIAL_LABEL, PARTS, dayTime, draftsOf, isProduct, pieces, productStages, shownOption, type FinishRead, type ItemDraft, type Material,
} from '@/lib/orders/finishApprovals'
import { salesAction, saveFinishes } from '@/lib/orders/finishApprovalsApi'
import { FinishChooser } from './FinishChooser'
import type { ManyStart } from './FinishMany'
import { cx, Dialog, matClass, SayDialog, Shade } from './parts'
import s from './finishes.module.css'

const blank = (items: readonly ItemDraft[], material: Material): ItemDraft => {
  const used = items.filter(i => i.material === material).map(i => i.part)
  return { material, part: used.length === 0 ? FULL : PARTS[material].find(p => !used.includes(p)) ?? '', options: [], note: '' }
}

export function FinishEditor({ submissionId, read, start, urls, onUrl, picture, piWords, metres, onChanged, onClose, onSend, onMany }: {
  submissionId: string; read: FinishRead; start: { seq: string; itemId?: string; material?: Material }
  urls: Readonly<Record<string, string>>; onUrl: (path: string, url: string) => void
  picture: (seq: string, small: boolean) => React.ReactNode; piWords: (seq: string) => string; metres: (seq: string) => number | null
  onChanged: () => Promise<unknown>; onClose: () => void; onSend: () => void; onMany: (finish: NonNullable<ManyStart['finish']>) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [seq, setSeq] = useState(start.seq)
  // Opened from a material's own button: that one is added and open. Nothing is saved until something is chosen.
  const [items, setItems] = useState<ItemDraft[]>(() => { const d = draftsOf(read.items, start.seq); return start.material ? [...d, blank(d, start.material)] : d })
  const [at, setAt] = useState(() => (start.material ? items.length - 1 : Math.max(0, items.findIndex(i => i.id === start.itemId))))
  const [none, setNone] = useState(() => !!read.sheet?.no_finish.includes(start.seq))
  const [dirty, setDirty] = useState(false)
  const [adding, setAdding] = useState(items.length === 0)
  const [other, setOther] = useState<string | null>(null)
  const [ask, setAsk] = useState<'ask_ops' | 'ask_change' | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [left, setLeft] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  /** The choice whose message box was opened. */
  const [msg, setMsg] = useState('')
  const here = useRef<HTMLLIElement>(null)
  useEffect(() => { here.current?.scrollIntoView({ block: 'nearest' }) }, [seq, listOpen, q, left])
  const n = read.products.findIndex(p => p.seq === seq)
  const product = read.products[n]
  const todo = read.products.filter(p => productStages(read, p.seq).includes('none'))
  // Next and Previous walk through these, so "Still to choose" skips the ones already done. A search does not stop them.
  const walk = left ? read.products.filter(p => todo.includes(p) || p.seq === seq) : read.products
  const shown = walk.filter(p => isProduct(p, q))
  const next = read.products.find((p, k) => k > n && walk.includes(p))
  const before = read.products.findLast((p, k) => k < n && walk.includes(p))
  const cur = items[at]
  const saved = read.items.find(i => i.id === cur?.id)
  const locked = !!read.sheet?.accepted_at && (saved?.state === 'approved' || saved?.state === 'reopen')
  const sends = cur?.client_sends ?? !!saved?.client_supplies_at
  const named = cur ? [FULL, ...PARTS[cur.material]] : []
  const isOther = !!cur && (other !== null || !named.includes(cur.part))
  const curKey = `${seq}:${cur?.id ?? at}`
  const patch = (p: Partial<ItemDraft>) => { setDirty(true); setErr(''); setItems(xs => xs.map((x, k) => (k === at ? { ...x, ...p } : x))) }
  const open = (to: string) => { const d = draftsOf(read.items, to); setSeq(to); setItems(d); setAt(0); setNone(!!read.sheet?.no_finish.includes(to)); setAdding(d.length === 0); setOther(null); setDirty(false); setErr('') }
  const add = (material: Material) => {
    setItems(xs => [...xs, blank(xs, material)]); setAt(items.length); setAdding(false); setNone(false); setOther(null); setDirty(true)
  }
  const close = () => { if (!dirty || window.confirm('Leave without saving your changes to this product?')) onClose() }

  /** Saves this product if it changed. False: it could not be saved, so stay on it. */
  const keep = async (): Promise<boolean> => {
    if (!dirty) return true
    if (items.some(i => !i.part.trim())) { setErr('Say which part each one is for.'); return false }
    setBusy(true); setErr('')
    try { await saveFinishes(supabase, submissionId, [{ seq, items, no_finish: none }]); setDirty(false); await onChanged(); return true }
    catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.'); await onChanged(); return false } finally { setBusy(false) }
  }
  const go = async (to: string) => { setListOpen(false); if (to !== seq && await keep()) open(to) }
  const finish = async (then?: () => void) => { if (await keep()) { onClose(); then?.() } }

  const history = saved ? read.events.filter(e => e.item_id === saved.id).slice().reverse() : []
  const hint = piWords(seq)
  return (
    <Dialog wide title={product?.name ?? 'Product'} sub={[product?.code, pieces(product?.qty ?? null), `Product ${n + 1} of ${read.products.length}`].filter(Boolean).join(' · ')} busy={busy} onClose={close} tools={<>
      <button type="button" className={cx(s.btn, s.phone)} aria-expanded={listOpen} onClick={() => setListOpen(o => !o)}>All products</button>
      <button type="button" className={s.btn} aria-label="Previous product" disabled={busy || !before} onClick={() => void go(before!.seq)}><ChevronLeft size={17} aria-hidden /><span className={s.desk}>Previous</span></button>
      <button type="button" className={s.btn} aria-label="Next product" disabled={busy || !next} onClick={() => void go(next!.seq)}><span className={s.desk}>Next</span><ChevronRight size={17} aria-hidden /></button>
    </>} foot={<>
      <span className={cx(s.grow, s.mut, s.desk)}>{busy ? 'Saving…' : 'Your choices are saved when you go to another product.'}</span>
      {err && <span role="alert" className={s.err}>{err}</span>}
      {!adding && cur && cur.options.length > 0 && !!cur.part.trim() && !locked && read.products.length > 1 && <button type="button" className={s.btn} disabled={busy} onClick={() => void finish(() => onMany({ material: cur.material, part: cur.part.trim(), options: cur.options }))}>Use on other products too</button>}
      {start.itemId && <button type="button" className={s.btn} disabled={busy} onClick={() => void finish(onSend)}>Save, then send</button>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void finish()}>Save and close</button>
    </>}>
      <div className={cx(s.body, s.body3)}>
        <nav className={cx(s.list, listOpen && s.listOpen)} aria-label="All products">
          <input className={s.in} type="search" aria-label="Search product name or code" placeholder="Search name or code" value={q} onChange={e => setQ(e.target.value)} />
          <div className={s.bar} style={{ gap: 14 }}>{[false, true].map(x => <button key={String(x)} type="button" aria-pressed={left === x} className={cx(s.tab, left === x && s.tabOn)} onClick={() => setLeft(x)}>{x ? `Still to choose ${todo.length}` : `All ${read.products.length}`}</button>)}</div>
          <ul>{shown.map(p => (
            <li key={p.seq} ref={p.seq === seq ? here : undefined} className={cx(s.pick, p.seq === seq && s.pickOn)}>
              {picture(p.seq, true)}
              <button type="button" aria-current={p.seq === seq || undefined} disabled={busy} onClick={() => void go(p.seq)}><b>{p.name}</b><br /><span className={s.mut}>{p.code}</span></button>
              {!todo.includes(p) && <Check size={17} color="#276247" aria-label="Chosen" />}
            </li>))}
            {!shown.length && <li className={s.mut}>No product matches.</li>}</ul>
        </nav>
        <div className={s.side}>
          <div>{picture(seq, false)}</div>
          {hint && <div className={s.small}><b>The PI says</b><br />{hint}</div>}
          <b>This product needs</b>
          {items.length === 0 && <span className={cx(s.mut, s.small)}>{none ? 'No fabric or finish.' : 'Nothing added yet.'}</span>}
          {items.map((i, k) => (
            <button key={i.id ?? `new${k}`} type="button" aria-pressed={k === at && !adding} className={cx(s.need, k === at && !adding && s.needOn)} onClick={() => { setAt(k); setAdding(false); setOther(null) }}>
              <Shade small option={shownOption({ options: i.options, picked: null })} urls={urls} />
              <span className={s.grow} style={{ minWidth: 0 }}><span className={matClass(i.material)}>{MATERIAL_LABEL[i.material]}</span> · {i.part || 'which part?'}<br />
                <span className={s.mut}>{i.options.length > 1 ? `${i.options.length} options for the client` : i.options[0]?.name ?? 'Not chosen yet'}{(i.client_sends ?? !!read.items.find(x => x.id === i.id)?.client_supplies_at) && ' · Client sends it'}</span></span>
              {(i.options.length > 0 || i.material === 'fabric' && (i.client_sends ?? !!read.items.find(x => x.id === i.id)?.client_supplies_at)) && <Check size={17} color="#276247" aria-label="Chosen" />}
            </button>
          ))}
          <button type="button" className={cx(s.btn, adding && s.on)} onClick={() => setAdding(true)}><Plus size={16} aria-hidden />Add another</button>
          {history.length > 0 && <><b style={{ marginTop: 8 }}>What happened</b><ul className={s.log}>
            {history.map((e, k) => <li key={k}><b>{e.who === 'client' ? 'Client' : e.name ?? (e.who === 'sales' ? 'Sales' : 'Operations')}</b> <span className={s.mut}>{dayTime(e.at)}</span><br />{e.text}</li>)}
          </ul></>}
        </div>
        <div className={s.main}>
          {adding || !cur ? <>
            <h3 className={s.h3}>What does it need?</h3>
            <div className={s.bar}>{MATERIALS.map(m => <button key={m} type="button" className={s.btn} onClick={() => add(m)}>{MATERIAL_LABEL[m]}</button>)}</div>
            {items.length === 0 && <label className={s.check}><input type="checkbox" checked={none} onChange={e => { setNone(e.target.checked); setDirty(true) }} />This product needs no finish or fabric</label>}
          </> : <>
            {saved?.client_note && saved.state !== 'approved' && <div className={s.say}><b>The client said:</b> {saved.client_note}</div>}
            {saved?.client_photo && saved.state !== 'approved' && urls[saved.client_photo] && <a href={urls[saved.client_photo]} target="_blank" rel="noreferrer" className={s.link}>See the client’s photo</a>}
            {saved?.ops_note && saved.state === 'ops_problem' && <div className={s.say}><b>Operations said:</b> {saved.ops_note}</div>}
            <h3 className={s.h3}>{locked ? MATERIAL_LABEL[cur.material] : cur.material === 'fabric' ? 'Where is the fabric from?' : `Which ${MATERIAL_LABEL[cur.material].toLowerCase()}?`}</h3>
            {locked ? <>
              <div className={s.info}>{saved!.approved_name} approved this on {dayTime(saved!.approved_at)}, and Operations has the final list. A change needs Operations’ yes first.</div>
              <div className={s.card}><Shade option={shownOption(saved!)} urls={urls} /><div className={s.cardText}><div className={s.name}>{shownOption(saved!)?.name}</div>Code <span className={s.code}>{shownOption(saved!)?.code ?? '-'}</span></div></div>
              {saved!.state === 'approved' && <div><button type="button" className={s.btn} onClick={() => setAsk('ask_change')}>Ask to change it</button></div>}
            </> : <>
              {saved?.state === 'approved' && <div className={s.info}>{saved.approved_name} approved this on {dayTime(saved.approved_at)}. If you choose another, the client must approve again.</div>}
              {saved?.state === 'with_client' && <div className={s.info}>This is with the client now. If you choose another, it leaves their page until you send it again.</div>}
              <FinishChooser key={curKey} submissionId={submissionId} seq={seq} material={cur.material} forWhat={`${product?.name ?? 'Product'}, ${cur.part}`} pieces={product?.qty ?? 0}
                metres={cur.part === FULL ? metres(seq) : null} options={cur.options} sends={cur.material === 'fabric' ? sends : undefined} received={!!saved?.received_at}
                onChange={(options, client_sends) => patch({ options, ...(client_sends === undefined ? {} : { client_sends }) })} urls={urls} onUrl={onUrl} refused={saved?.state === 'change' ? shownOption(saved) : saved?.previous} />
              <div className={s.last}>
                <label>Used on<select value={isOther ? '' : cur.part} onChange={e => { setOther(e.target.value ? null : ''); patch({ part: e.target.value }) }}>
                  {named.map(p => <option key={p} value={p}>{p}</option>)}<option value="">Other part</option></select></label>
                {isOther && <input className={s.in} style={{ width: 220 }} aria-label="Name of the part" placeholder="Name of the part" maxLength={80} value={cur.part} onChange={e => { setOther(''); patch({ part: e.target.value }) }} />}
                {!cur.note && msg !== curKey && <button type="button" className={s.link} onClick={() => setMsg(curKey)}>Add a message to the client</button>}
                {saved && ['ready', 'change'].includes(saved.state) && cur.options.length > 0 && !dirty && <button type="button" className={s.link} onClick={() => setAsk('ask_ops')}>Ask Operations a question</button>}
                <span className={s.grow} />
                <button type="button" className={cx(s.link, s.mut)} onClick={() => { setItems(xs => xs.filter((_, k) => k !== at)); setAt(0); setDirty(true) }}>Remove {MATERIAL_LABEL[cur.material].toLowerCase()}</button>
              </div>
              {(cur.note || msg === curKey) && <label className={s.field}>Message to the client<textarea className={s.in} rows={2} maxLength={400} autoFocus={msg === curKey} value={cur.note} onChange={e => { setMsg(curKey); patch({ note: e.target.value }) }} /></label>}
            </>}
          </>}
        </div>
      </div>
      {ask && saved && <SayDialog title={ask === 'ask_ops' ? 'Ask Operations a question' : 'Ask Operations to allow a change'} label={ask === 'ask_ops' ? 'Your question' : 'What the client wants, and why'} action="Send to Operations"
        onClose={() => setAsk(null)} onSubmit={async note => { await salesAction(supabase, saved.id, ask, note); await onChanged(); onClose() }} />}
    </Dialog>
  )
}

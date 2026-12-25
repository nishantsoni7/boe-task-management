'use client'

// One finish on many products at once: the fast way to fill a big order.

import { useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { FULL, MATERIALS, MATERIAL_LABEL, PARTS, draftsOf, many, pieces, type FinishOption, type FinishRead, type Material } from '@/lib/orders/finishApprovals'
import { saveFinishes } from '@/lib/orders/finishApprovalsApi'
import { FinishChooser } from './FinishChooser'
import { cx, Dialog } from './parts'
import s from './finishes.module.css'

export function FinishMany({ submissionId, read, urls, onUrl, onChanged, onClose }: {
  submissionId: string; read: FinishRead; urls: Readonly<Record<string, string>>; onUrl: (path: string, url: string) => void; onChanged: () => Promise<unknown>; onClose: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [material, setMaterial] = useState<Material>('wood')
  const [part, setPart] = useState(FULL)
  const [options, setOptions] = useState<FinishOption[]>([])
  const [ticked, setTicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const has = (seq: string) => read.items.find(i => i.item_sequence === seq && i.material === material && i.part.trim().toLowerCase() === part.trim().toLowerCase())
  // An approved finish is changed one by one, on purpose.
  const free = (seq: string) => { const i = has(seq); return !i || i.state !== 'approved' && i.state !== 'reopen' }
  const chosen = read.products.filter(p => ticked.includes(p.seq) && free(p.seq))
  const give = async () => {
    setBusy(true); setErr('')
    try {
      await saveFinishes(supabase, submissionId, chosen.map(p => {
        const items = draftsOf(read.items, p.seq), old = has(p.seq)
        return { seq: p.seq, items: old ? items.map(i => (i.id === old.id ? { ...i, options } : i)) : [...items, { material, part: part.trim(), options, note: '' }] }
      }))
      await onChanged(); onClose()
    } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.'); setBusy(false) }
  }
  return (
    <Dialog title="One finish, many products" sub="The fastest way to fill a big order" busy={busy} onClose={onClose} foot={<>
      <span className={s.grow}>{options.length > 0 && chosen.length > 0 && `${options.map(o => o.name).join(' or ')} on ${many(chosen.length, 'product')}, ${pieces(chosen.reduce((n, p) => n + (p.qty ?? 0), 0))}`}</span>
      {err && <span role="alert" className={s.err}>{err}</span>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !options.length || !chosen.length || !part.trim()} onClick={() => void give()}>{busy ? 'Saving…' : `Give to ${many(chosen.length, 'product')}`}</button>
    </>}>
      <div className={s.main} style={{ flex: 1 }}>
        <div className={s.tabs} role="group" aria-label="Material">{MATERIALS.map(m => <button key={m} type="button" aria-pressed={m === material} className={cx(s.tab, m === material && s.tabOn)} onClick={() => { setMaterial(m); setPart(FULL); setOptions([]) }}>{MATERIAL_LABEL[m]}</button>)}</div>
        <h3 className={s.h3}>1. Pick the finish</h3>
        <FinishChooser key={material} submissionId={submissionId} seq="many" material={material} forWhat="many products" pieces={chosen.reduce((n, p) => n + (p.qty ?? 0), 0)} options={options} onChange={setOptions} urls={urls} onUrl={onUrl} />
        <h3 className={s.h3}>2. Which part?</h3>
        <div className={s.bar}>{[FULL, ...PARTS[material]].map(p => <button key={p} type="button" aria-pressed={p === part} className={cx(s.btn, p === part && s.on)} onClick={() => setPart(p)}>{p}</button>)}</div>
        <div className={s.bar}><h3 className={cx(s.h3, s.grow)}>3. Tick the products</h3>
          <button type="button" className={s.link} onClick={() => setTicked(t => (t.length ? [] : read.products.filter(p => free(p.seq)).map(p => p.seq)))}>{ticked.length ? 'Clear' : 'Tick all'}</button></div>
        <div className={s.cards}>{read.products.map(p => {
          const old = has(p.seq), ok = free(p.seq)
          return (
            <label key={p.seq} className={cx(s.card, s.check, ticked.includes(p.seq) && ok && s.mine)}>
              <input type="checkbox" disabled={!ok} checked={ok && ticked.includes(p.seq)} onChange={e => setTicked(t => (e.target.checked ? [...t, p.seq] : t.filter(x => x !== p.seq)))} />
              <span className={s.cardText}><span className={s.name}>{p.name}</span><br />{[p.code, pieces(p.qty)].filter(Boolean).join(' · ')}<br />
                <span className={s.mut}>{!ok ? 'Already approved' : old?.options.length ? `Now: ${old.options.map(o => o.name).join(' or ')}` : `No ${MATERIAL_LABEL[material].toLowerCase()} here yet`}</span></span>
            </label>
          )
        })}</div>
      </div>
    </Dialog>
  )
}

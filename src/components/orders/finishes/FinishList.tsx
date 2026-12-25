'use client'

// Every product of the Order in one list, from the first day: find one, open it, or tick several and give them the same finish.

import { useState, type ReactNode } from 'react'
import { MATERIAL_LABEL, STAGE_LABEL, STAGES, isProduct, many, optionCodes, optionFinish, optionNames, pieces, productStage, shownOption, stateText, turnOf, type FinishItem, type FinishRead, type ProductStage } from '@/lib/orders/finishApprovals'
import { cx, matClass, Shade } from './parts'
import s from './finishes.module.css'

export function FinishList({ read, urls, edit, ticked, onTick, picture, hint, onOpen, onMany, onProof }: {
  read: FinishRead; urls: Readonly<Record<string, string>>
  /** Sales, while the list is still open. Without it the list is only read. */
  edit: boolean
  ticked: readonly string[]; onTick: (seqs: string[]) => void
  picture: (seq: string) => ReactNode; hint: (seq: string) => string
  onOpen?: (seq: string, itemId?: string) => void; onMany: () => void; onProof: (path: string) => void
}) {
  const [q, setQ] = useState('')
  const [stage, setStage] = useState<ProductStage | null>(null)
  const stages = new Map(read.products.map(p => [p.seq, productStage(read, p.seq)]))
  const shown = read.products.filter(p => (!stage || stages.get(p.seq) === stage) && isProduct(p, q))
  const all = shown.length > 0 && shown.every(p => ticked.includes(p.seq))
  const chosen = read.products.filter(p => ticked.includes(p.seq))
  const chip = (i: FinishItem) => <>
    <Shade small option={shownOption(i)} urls={urls} />
    <span className={s.chipText}><span><span className={matClass(i.material)}>{MATERIAL_LABEL[i.material]}</span> · {i.part}</span><b>{optionNames(i)}</b>
      <span className={s.mut}>{[optionCodes(i), optionFinish(i)].filter(Boolean).join(' · ')}</span><span className={cx(s.pill, s[`p_${turnOf(i)}`])}>{stateText(i)}</span></span></>
  return (
    <section>
      <div className={s.find}>
        <input className={s.in} type="search" aria-label="Search product name or code" placeholder="Search product name or code" value={q} onChange={e => setQ(e.target.value)} />
        <div className={s.bar} role="group" aria-label="Show">
          {[null, ...STAGES].map(x => <button key={x ?? 'all'} type="button" aria-pressed={stage === x} className={cx(s.btn, stage === x && s.on)} onClick={() => setStage(x)}>{x ? STAGE_LABEL[x] : 'All'} {x ? [...stages.values()].filter(v => v === x).length : read.products.length}</button>)}
        </div>
      </div>
      <div className={s.rows}>
        {edit && shown.length > 0 && <label className={cx(s.check, s.rowHead)}><input type="checkbox" checked={all} onChange={() => { const now = shown.map(p => p.seq); onTick(all ? ticked.filter(x => !now.includes(x)) : [...new Set([...ticked, ...now])]) }} />{all ? 'Clear' : 'Tick'} all {shown.length}</label>}
        {shown.map(p => {
          const items = read.items.filter(i => i.item_sequence === p.seq), on = edit && ticked.includes(p.seq), said = hint(p.seq)
          return (
            <div key={p.seq} className={cx(s.row, on && s.rowOn)}>
              {edit && <label className={cx(s.check, s.tickBox)}><input type="checkbox" aria-label={`Tick ${p.name ?? 'product'}, ${p.code ?? ''}`} checked={on} onChange={e => onTick(e.target.checked ? [...ticked, p.seq] : ticked.filter(x => x !== p.seq))} /></label>}
              <div className={s.rowWho}>{picture(p.seq)}<div style={{ minWidth: 0 }}><b>{p.name}</b><div className={cx(s.mut, s.small)}>{[p.code, pieces(p.qty)].filter(Boolean).join(' · ')}</div></div></div>
              <div className={s.chips}>
                {items.map(i => <div key={i.id}>{onOpen ? <button type="button" className={s.chip} onClick={() => onOpen(p.seq, i.id)}>{chip(i)}</button> : <div className={s.chip}>{chip(i)}</div>}
                  {i.proof_path && <button type="button" className={s.link} onClick={() => onProof(i.proof_path!)}>Proof</button>}</div>)}
                {!items.length && <span className={s.mut}>{read.sheet?.no_finish.includes(p.seq) ? 'No finish needed' : `Nothing chosen yet${said ? `. The PI says ${said}` : ''}`}</span>}
              </div>
              {edit && onOpen && <button type="button" className={s.btn} aria-label={`${items.length ? 'Change' : 'Choose'} finish for ${p.name ?? 'product'}, ${p.code ?? ''}`} onClick={() => onOpen(p.seq)}>{items.length ? 'Change finish' : 'Choose finish'}</button>}
            </div>
          )
        })}
        {!shown.length && <p className={s.mut} style={{ padding: 14, margin: 0 }}>No product matches.</p>}
      </div>
      {edit && chosen.length > 0 && <div className={s.ticked} role="status">
        <b className={s.grow}>{many(chosen.length, 'product')} ticked · {pieces(chosen.reduce((n, p) => n + (p.qty ?? 0), 0))}</b>
        <button type="button" className={s.btn} onClick={() => onTick([])}>Clear</button>
        <button type="button" className={cx(s.btn, s.pri)} onClick={onMany}>{chosen.length === 1 ? 'Give it a finish' : `Give all ${chosen.length} the same finish`}</button>
      </div>}
    </section>
  )
}

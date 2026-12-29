'use client'

// Every product of the Order in one table, a column for each kind of material: what is chosen, whom it waits for, and a button that opens
// exactly the missing one. Several ticked products get the same choice together.

import type { ReactNode } from 'react'
import { MATERIAL_LABEL, STAGE_LABEL, STAGES, asksSales, isProduct, many, optionCodes, optionFinish, optionNames, pieces, productStages, roundNo, shortState, shownOption, stateText, turnOf, type FinishItem, type FinishRead, type Material, type ProductStage } from '@/lib/orders/finishApprovals'
import { cx, Shade } from './parts'
import s from './finishes.module.css'

const COLUMNS: readonly { head: string; materials: readonly Material[] }[] = [
  { head: 'Fabric', materials: ['fabric'] }, { head: 'Wood finish', materials: ['wood'] }, { head: 'Metal finish', materials: ['metal'] },
  { head: 'Marble', materials: ['marble'] }, { head: 'Rope / Wicker', materials: ['rope', 'wicker'] },
]

/** The counts of the Order; each one is also the filter. */
export function StageStrip({ read, stage, onStage }: { read: FinishRead; stage: ProductStage | null; onStage: (s: ProductStage | null) => void }) {
  const all = read.products.map(p => productStages(read, p.seq))
  return (
    <div className={s.strip} role="group" aria-label="Show">
      {[null, ...STAGES].map(x => {
        const n = x ? all.filter(v => v.includes(x)).length : read.products.length
        return <button key={x ?? 'all'} type="button" aria-pressed={stage === x} className={cx(stage === x && s.stripOn, !n && s.stripZero)} onClick={() => onStage(x)}><b className={n && x ? s[`t_${x}`] : undefined}>{n}</b><span>{x ? STAGE_LABEL[x] : 'All products'}</span></button>
      })}
    </div>
  )
}

export function FinishList({ read, urls, edit, stage, q, ticked, onTick, picture, says, onAdd, onItem, onMany }: {
  read: FinishRead; urls: Readonly<Record<string, string>>
  /** Sales, while the list is still open. Without it the list is only read. */
  edit: boolean
  stage: ProductStage | null; q: string
  ticked: readonly string[]; onTick: (seqs: string[]) => void
  picture: (seq: string) => ReactNode; says: (seq: string, materials: readonly Material[]) => string
  onAdd: (seq: string, material?: Material) => void; onItem: (i: FinishItem) => void; onMany: () => void
}) {
  const shown = read.products.filter(p => (!stage || productStages(read, p.seq).includes(stage)) && isProduct(p, q))
  const all = shown.length > 0 && shown.every(p => ticked.includes(p.seq))
  const chosen = read.products.filter(p => ticked.includes(p.seq))
  const cell = (i: FinishItem) => {
    const n = roundNo(read.events, i.id)
    return (
      <button key={i.id} type="button" className={s.cell} onClick={() => onItem(i)}>
        <Shade small option={shownOption(i)} urls={urls} />
        <span><b>{optionNames(i)}</b>{n > 1 && <i className={s.round}>Round {n}</i>}
          <span className={s.cellMut}>{[i.part, optionCodes(i), optionFinish(i)].filter(Boolean).map((x, k) => <span key={k}>{k > 0 && ' · '}<span className={s.nb}>{x}</span></span>)}</span>
          <span className={cx(s.state, s[`t_${asksSales(i) ? 'sales' : turnOf(i)}`])} title={stateText(i)}>{shortState(i)}</span>{i.client_supplies_at && <i className={s.round}>{i.received_at ? 'Received from client' : 'Client sends it'}</i>}</span>
      </button>
    )
  }
  return (
    <section>
      <div className={s.tableBox}><table className={s.table}>
        <colgroup>{edit && <col className={s.colTick} />}<col className={s.colWho} />{COLUMNS.map(c => <col key={c.head} />)}</colgroup>
        <thead><tr>
          {edit && <th scope="col"><input type="checkbox" aria-label={`Tick all ${shown.length}`} disabled={!shown.length} checked={all} onChange={() => { const now = shown.map(p => p.seq); onTick(all ? ticked.filter(x => !now.includes(x)) : [...new Set([...ticked, ...now])]) }} /></th>}
          <th scope="col">Product</th>{COLUMNS.map(c => <th key={c.head} scope="col">{c.head}</th>)}
        </tr></thead>
        <tbody>
          {shown.map(p => {
            const items = read.items.filter(i => i.item_sequence === p.seq), on = edit && ticked.includes(p.seq), none = !items.length && !!read.sheet?.no_finish.includes(p.seq), of = `${p.name ?? 'product'}, ${p.code ?? ''}`
            return (
              <tr key={p.seq} className={on ? s.rowOn : undefined}>
                {edit && <td className={s.tdTick}><label><input type="checkbox" aria-label={`Tick ${of}`} checked={on} onChange={e => onTick(e.target.checked ? [...ticked, p.seq] : ticked.filter(x => x !== p.seq))} /></label></td>}
                <th scope="row" className={s.tdWho}><div className={s.rowWho}>{picture(p.seq)}<div style={{ minWidth: 0 }}><b>{p.name}</b><div className={cx(s.mut, s.small)}>{[p.code, pieces(p.qty)].filter(Boolean).join(' · ')}</div></div></div></th>
                {none ? <td colSpan={COLUMNS.length} className={s.tdFull}><span className={s.mut}>Needs no fabric or finish</span>{edit && <button type="button" className={s.link} style={{ marginLeft: 12 }} onClick={() => onAdd(p.seq)}>Change</button>}</td>
                  : COLUMNS.map(c => {
                    const mine = items.filter(i => c.materials.includes(i.material)), hint = mine.length ? '' : says(p.seq, c.materials)
                    return (
                      <td key={c.head} className={cx(mine.length > 0 && s.tdFull, !mine.length && items.length > 0 && !hint && s.tdQuiet)}>
                        {mine.map(cell)}
                        {!mine.length && edit && <div className={s.adds}>{c.materials.map(m => <button key={m} type="button" className={cx(s.add, items.length > 0 && s.addQuiet)} aria-label={`Add ${MATERIAL_LABEL[m].toLowerCase()} for ${of}`} onClick={() => onAdd(p.seq, m)}><i aria-hidden>+</i>{MATERIAL_LABEL[m]}</button>)}</div>}
                        {hint && <div className={s.hint} title={hint}>PI: {hint}</div>}
                      </td>
                    )
                  })}
                {edit && items.length > 0 && <td className={s.tdMore}><button type="button" className={s.link} onClick={() => onAdd(p.seq)}>+ Add fabric, finish, marble or rope</button></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
        {!shown.length && <p className={s.mut} style={{ padding: 14, margin: 0 }}>No product matches.</p>}
      </div>
      {edit && chosen.length > 0 && <div className={s.ticked} role="status">
        <b className={s.grow}>{many(chosen.length, 'product')} ticked · {pieces(chosen.reduce((n, p) => n + (p.qty ?? 0), 0))}</b>
        <button type="button" className={s.btn} onClick={() => onTick([])}>Clear</button>
        <button type="button" className={cx(s.btn, s.pri)} onClick={onMany}>{chosen.length === 1 ? 'Choose for it' : chosen.length === 2 ? 'Choose for both together' : `Choose for all ${chosen.length} together`}</button>
      </div>}
    </section>
  )
}

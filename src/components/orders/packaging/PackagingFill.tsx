'use client'

// Sales fills the packaging: one click per product, or many at once. Saved as it is chosen, with Undo.

import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AppLink as Link } from '@/components/ui/AppLink'
import { formatInr } from '@/lib/pi/previewView'
import { BCF_MEANS, PACKAGING_LABEL, lineDone, orderTitle, quotedPackingTotal, type Packaging, type PackagingData, type PackagingLine } from '@/lib/orders/packaging'
import { packagingKey, packagingListKey, readPackaging, savePackaging, type PackagingChange } from './api'
import { PackagingShell, Picture, ReadError, usePictures } from './parts'
import s from './packaging.module.css'

const TYPES: readonly Packaging[] = ['bcf', 'carton']
type Tab = 'all' | 'todo' | 'bcf' | 'carton' | 'risk'
const TABS: readonly [Tab, string, (l: PackagingLine) => boolean][] = [
  ['all', 'All', () => true],
  ['todo', 'To fill', l => !lineDone(l)],
  ['bcf', 'BCF', l => l.packaging === 'bcf'],
  ['carton', 'Carton', l => l.packaging === 'carton'],
  ['risk', 'Carton, not charged', l => l.carton_charged === false],
]
const change = (l: PackagingLine): PackagingChange => ({ key: l.key, packaging: l.packaging, carton_charged: l.carton_charged })

export function PackagingFill({ submissionId }: { submissionId: string }) {
  const client = useQueryClient()
  const q = useQuery({ queryKey: packagingKey(submissionId), queryFn: () => readPackaging(submissionId) })
  const lines = q.data?.lines ?? []
  const urls = usePictures(lines)
  const [tab, setTab] = useState<Tab>('all')
  const [find, setFind] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [undo, setUndo] = useState<{ message: string; changes: PackagingChange[] } | null>(null)
  const [saving, setSaving] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  // The screen changes at once; saves go one after another so a later choice never loses to an earlier one.
  const apply = (changes: PackagingChange[], message: string | null) => {
    if (!changes.length) return
    const byKey = new Map(changes.map(c => [c.key, c]))
    const before = lines.filter(l => byKey.has(l.key)).map(change)
    client.setQueryData<PackagingData>(packagingKey(submissionId), d => d && { ...d, lines: d.lines.map(l => ({ ...l, ...byKey.get(l.key) })) })
    setUndo(message ? { message, changes: before } : null)
    setPicked(new Set())
    setFailed(null)
    setSaving(n => n + 1)
    queue.current = queue.current
      .then(() => savePackaging(submissionId, changes))
      .then(() => client.invalidateQueries({ queryKey: packagingListKey }))
      .catch((e: Error) => { setFailed(`${e.message} The list below shows what is saved.`); setUndo(null); return q.refetch() })
      .finally(() => setSaving(n => n - 1))
  }
  const setType = (targets: PackagingLine[], type: Packaging | null, message: string) =>
    apply(targets.filter(l => l.packaging !== type).map(l => ({ key: l.key, packaging: type, carton_charged: null })), message)
  const setCharged = (targets: PackagingLine[], charged: boolean, message: string) =>
    apply(targets.filter(l => l.packaging === 'carton').map(l => ({ key: l.key, packaging: 'carton' as const, carton_charged: charged })), message)

  const needle = find.trim().toLowerCase()
  const match = TABS.find(t => t[0] === tab)![2]
  const shown = lines.filter(l => match(l) && (!needle || `${l.name ?? ''} ${l.code ?? ''}`.toLowerCase().includes(needle)))
  const selected = shown.filter(l => picked.has(l.key))
  const done = lines.filter(lineDone).length
  const notCharged = lines.filter(l => l.carton_charged === false).length
  const sub = q.data?.submission
  const sheetTotal = quotedPackingTotal(lines)
  const can = q.data?.can_edit ?? false
  const back = sub?.order_id ? `/orders/${sub.order_id}` : `/orders/drafts/${submissionId}`
  const all = shown.length > 0 && selected.length === shown.length
  const productsText = (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`

  return (
    <PackagingShell title={sub ? `Packaging · ${orderTitle(sub.order_number)}` : 'Packaging'} subtitle={sub?.client_name ?? BCF_MEANS} onRefresh={() => q.refetch()}>
      {q.isError ? <ReadError error={q.error} retry={() => void q.refetch()} /> : !q.data ? <p role="status" className={s.muted}>Loading…</p> : <>
        <div className={s.row}>
          <span className={s.muted}>{BCF_MEANS}</span>
          <span className={s.grow} />
          <span role="status" className={s.muted}>{!can ? 'View only' : saving ? 'Saving…' : 'Saved automatically'}</span>
          <Link className="boe-btn boe-btn-ghost" href={back}>{sub?.order_id ? 'Back to order' : 'Back to PI'}</Link>
          <Link className="boe-btn boe-btn-ghost" href={`/orders/packaging/${submissionId}`}>Packing list</Link>
        </div>

        <div className={`${s.panel} ${s.stats}`}>
          <div className={s.stat}>Complete<b>{done} of {lines.length} products</b>
            <div className={s.meter} aria-hidden="true"><span className={done === lines.length ? s.fillBcf : s.fill} style={{ width: `${(done * 100) / (lines.length || 1)}%` }} /></div></div>
          <div className={s.stat}>Packing charged on PI
            <b>{sub!.packing_cost !== null && sub!.packing_cost_meaning === 'numeric' ? formatInr(sub!.packing_cost) : sub!.packing_cost_meaning === 'included' ? 'Included' : 'Not a figure'}</b>
            <span className={s.muted}>Cost sheet total {sheetTotal === null ? 'not given' : formatInr(sheetTotal)}</span></div>
          <div className={`${s.stat} ${notCharged ? s.risk : ''}`}>Carton, not charged<b>{notCharged}</b><span>These cost us extra</span></div>
        </div>

        {selected.length === 0 ? (
          <div className={`${s.panel} ${s.tool}`}>
            {can && <><strong>All products same?</strong>
              {TYPES.map(t => <button key={t} type="button" className="boe-btn boe-btn-ghost" onClick={() => setType(lines, t, `All products set to ${PACKAGING_LABEL[t]}`)}>All {PACKAGING_LABEL[t]}</button>)}</>}
            <span className={s.grow} />
            <input type="search" className={s.input} aria-label="Find product or code" placeholder="Find product or code" value={find} onChange={e => setFind(e.target.value)} />
          </div>
        ) : (
          <div className={`${s.panel} ${s.tool} ${s.selection}`}>
            <strong>{selected.length} selected</strong>
            {TYPES.map(t => <button key={t} type="button" className={s.dark} onClick={() => setType(selected, t, `${productsText(selected.length)} set to ${PACKAGING_LABEL[t]}`)}>{PACKAGING_LABEL[t]}</button>)}
            <span>Carton cost charged:</span>
            <button type="button" className={s.dark} onClick={() => setCharged(selected, true, 'Carton cost marked as charged')}>Yes</button>
            <button type="button" className={s.dark} onClick={() => setCharged(selected, false, 'Carton cost marked as not charged')}>No</button>
            <span className={s.grow} />
            <button type="button" className={s.dark} onClick={() => setType(selected, null, `${productsText(selected.length)} cleared`)}>Clear type</button>
            <button type="button" className={s.dark} onClick={() => setPicked(new Set())}>Cancel</button>
          </div>
        )}
        {failed && <div role="alert" className={s.error}>{failed}</div>}
        {undo && selected.length === 0 && (
          <div role="status" className={`${s.ok} ${s.row}`}><strong>{undo.message}</strong>
            <button type="button" className="boe-btn boe-btn-ghost" onClick={() => apply(undo.changes, null)}>Undo</button></div>
        )}

        <div className={s.row}>
          {TABS.map(([key, label, test]) => (
            <button key={key} type="button" className={s.chip} aria-pressed={tab === key} onClick={() => { setTab(key); setPicked(new Set()) }}>{label} {lines.filter(test).length}</button>
          ))}
        </div>

        <div className={`${s.panel} ${s.scroll}`}>
          <table className={s.table}>
            <thead><tr>
              {can && <th><input type="checkbox" aria-label="Select all shown" checked={all} onChange={() => setPicked(all ? new Set() : new Set(shown.map(l => l.key)))} /></th>}
              <th>Product</th><th className={s.num}>Qty</th><th className={s.num}>Quoted packing</th><th>Packaging type</th><th>Carton cost charged?</th><th>Status</th>
            </tr></thead>
            <tbody>
              {shown.map(l => (
                <tr key={l.key} className={picked.has(l.key) ? s.picked : undefined}>
                  {can && <td><input type="checkbox" aria-label={`Select ${l.name ?? l.code ?? l.key}`} checked={picked.has(l.key)}
                    onChange={() => setPicked(p => { const next = new Set(p); if (!next.delete(l.key)) next.add(l.key); return next })} /></td>}
                  <td><div className={s.product}><Picture url={l.image_path ? urls[l.image_path] : undefined} /><div><strong>{l.name}</strong><div className={s.muted}>{l.code}</div></div></div></td>
                  <td className={s.num}>{Number(l.quantity)}</td>
                  <td className={s.num}>
                    {l.quoted_per_piece === null ? <strong>Not given</strong> : <><strong>{formatInr(l.quoted_per_piece)}</strong> <span className={s.muted}>/ pc · {formatInr(l.quoted_per_piece * Number(l.quantity))}</span></>}
                    <div className={s.muted}>{l.quoted_type ? `Sheet says: ${l.quoted_type}` : 'Sheet says nothing'}</div>
                  </td>
                  <td><div className={s.seg} role="group" aria-label={`Packaging type, ${l.name ?? l.key}`}>
                    {TYPES.map(t => <button key={t} type="button" disabled={!can} aria-pressed={l.packaging === t}
                      onClick={() => setType([l], l.packaging === t ? null : t, `${l.name ?? 'Product'}: ${l.packaging === t ? 'cleared' : PACKAGING_LABEL[t]}`)}>{PACKAGING_LABEL[t]}</button>)}
                  </div></td>
                  <td>{l.packaging !== 'carton' ? <span className={s.muted}>–</span> : (
                    <div className={s.seg} role="group" aria-label={`Carton cost charged, ${l.name ?? l.key}`}>
                      <button type="button" className={s.yes} disabled={!can} aria-pressed={l.carton_charged === true} onClick={() => setCharged([l], true, `${l.name ?? 'Product'}: carton cost charged`)}>Yes</button>
                      <button type="button" className={s.no} disabled={!can} aria-pressed={l.carton_charged === false} onClick={() => setCharged([l], false, `${l.name ?? 'Product'}: carton cost not charged`)}>No</button>
                    </div>
                  )}</td>
                  <td>{!l.packaging ? <span className={`${s.pill} ${s.none}`}>Choose type</span>
                    : l.packaging === 'carton' && l.carton_charged === null ? <span className={`${s.pill} ${s.none}`}>Answer cost</span>
                    : l.carton_charged === false ? <span className={`${s.pill} ${s.risk}`}>Not charged</span>
                    : <span className={`${s.pill} ${s.bcf}`}>Done</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!shown.length && <p className={s.empty}>{lines.length ? 'No products match. Choose All or clear the search.' : 'This PI has no products.'}</p>}
        </div>
        <p className={s.muted}>Wooden pallets for marble are our standard practice, charged or not, so they are not selected here.</p>
      </>}
    </PackagingShell>
  )
}

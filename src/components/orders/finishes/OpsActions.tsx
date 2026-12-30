'use client'

// What Operations can answer on one choice. Used in the Order and on Approvals for Operations.

import { useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { CLIENT_CHOOSES, MATERIAL_LABEL, clientChooses, needsStockCheck, shownOption, where, type FinishItem, type FinishOption } from '@/lib/orders/finishApprovals'
import { opsAction, type OpsAct } from '@/lib/orders/finishApprovalsApi'
import { FinishChooser } from './FinishChooser'
import { cx, Dialog, SayDialog } from './parts'
import s from './finishes.module.css'

const REASONS = ['Not enough stock', 'Cannot match the shade', 'Not right for outdoor use', 'Need more detail'] as const

/** Something here waits for Operations' answer. */
export const opsMustAnswer = (i: FinishItem, qty: number | null) => i.state === 'ops_check' || i.state === 'reopen' || needsStockCheck(i, qty)
export const toReceive = (i: FinishItem) => !i.received_at && (!!i.client_supplies_at || i.options.some(o => o.source === 'client')) && (i.state === 'approved' || i.state === 'ops_check' || clientChooses(i))

export function opsLine(i: FinishItem, qty: number | null): string {
  if (i.state === 'reopen') return `Sales asks to change it: ${i.client_note ?? ''}`
  if (i.state === 'ops_problem') return `You said: ${i.ops_note ?? ''}`
  if (needsStockCheck(i, qty)) return `Approved for ${i.approved_qty} pieces, the order now has ${qty}. Is there enough?`
  if (clientChooses(i)) return `${CLIENT_CHOOSES}. BOE does not buy this fabric${i.received_at ? '' : ', not received yet'}`
  if (toReceive(i)) return `${i.client_supplies_at ? 'Client is sending the material' : 'Client’s own fabric'}, not received yet${i.state === 'ops_check' ? '. Can we make it?' : ''}`
  return i.state === 'ops_check' ? 'Can we make this?' : ''
}

export function OpsActions({ item, product, qty, submissionId, onDone }: { item: FinishItem; product: string | null; qty: number | null; submissionId: string; onDone: () => Promise<unknown> }) {
  const supabase = useMemo(() => createClient(), [])
  const [dialog, setDialog] = useState<'problem' | 'refuse' | 'received' | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const act = async (a: OpsAct) => { try { await opsAction(supabase, item.id, a) } finally { await onDone() } }
  const tap = async (a: OpsAct) => { setBusy(true); setErr(''); try { await act(a) } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.') } finally { setBusy(false) } }
  const b = (t: string, on: () => void, pri = false) => <button key={t} type="button" className={cx(s.btn, pri && s.pri)} disabled={busy} onClick={on}>{t}</button>
  return (
    <div className={s.acts}>
      {err && <span role="alert" className={s.err}>{err}</span>}
      {toReceive(item) && b('Material received', () => setDialog('received'))}
      {item.state === 'ops_check' && [b('Cannot make', () => setDialog('problem')), b('Can make', () => void tap({ action: 'can_make' }), true)]}
      {item.state === 'reopen' && [b('Too late', () => setDialog('refuse')), b('Allow the change', () => void tap({ action: 'allow_change' }), true)]}
      {item.state === 'approved' && b('Raise a problem', () => setDialog('problem'))}
      {needsStockCheck(item, qty) && b('Enough stock', () => void tap({ action: 'stock_ok' }), true)}
      {dialog === 'refuse' && <SayDialog title="Too late to change" label="Why, for Sales" chips={['Material is already ordered', 'Production has started']} action="Tell Sales" onClose={() => setDialog(null)} onSubmit={note => act({ action: 'refuse_change', note })} />}
      {dialog === 'received' && <ReceivedDialog material={item.material} onClose={() => setDialog(null)} onSubmit={(metres, unit) => act({ action: 'received', metres, note: unit })} />}
      {dialog === 'problem' && <ProblemDialog item={item} product={product} qty={qty} submissionId={submissionId} onClose={() => setDialog(null)} onSubmit={(note, option) => act({ action: 'problem', note, option })} />}
    </div>
  )
}

const UNITS = [['m', 'Metres'], ['sq ft', 'Square feet'], ['pieces', 'Pieces']] as const

function ReceivedDialog({ material, onSubmit, onClose }: { material: FinishItem['material']; onSubmit: (m: number, unit: string) => Promise<void>; onClose: () => void }) {
  const [m, setM] = useState('')
  const [unit, setUnit] = useState<string>(material === 'fabric' || material === 'rope' ? 'm' : material === 'marble' ? 'sq ft' : 'pieces')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const n = Number(m)
  return (
    <Dialog narrow title="The client’s material arrived" onClose={onClose} busy={busy} foot={<><span className={s.grow} />{err && <span role="alert" className={s.err}>{err}</span>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !(n > 0)} onClick={() => { setBusy(true); onSubmit(n, unit).then(onClose, (e: Error) => { setErr(e.message); setBusy(false) }) }}>Save</button></>}>
      <div className={s.main}><label className={s.field}>Quantity received<input className={s.in} inputMode="decimal" value={m} onChange={e => setM(e.target.value)} /></label>
        <label className={s.field}>In<select className={s.in} value={unit} onChange={e => setUnit(e.target.value)}>{UNITS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label></div>
    </Dialog>
  )
}

function ProblemDialog({ item, product, qty, submissionId, onSubmit, onClose }: {
  item: FinishItem; product: string | null; qty: number | null; submissionId: string; onSubmit: (note: string, option: FinishOption | null) => Promise<void>; onClose: () => void
}) {
  const [note, setNote] = useState('')
  const [options, setOptions] = useState<FinishOption[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = () => { setBusy(true); setErr(''); onSubmit(note.trim(), options[0] ?? null).then(onClose, (e: Error) => { setErr(e.message); setBusy(false) }) }
  return (
    <Dialog title="What is the problem?" sub={`${where(product, item.part)} · ${MATERIAL_LABEL[item.material]} · ${shownOption(item)?.name ?? ''}`} onClose={onClose} busy={busy} foot={<>
      <span className={s.grow}>{options[0] ? `You suggest ${options[0].name}` : 'You can send it without a suggestion.'}</span>{err && <span role="alert" className={s.err}>{err}</span>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !note.trim()} onClick={go}>{busy ? 'Sending…' : 'Send to Sales'}</button></>}>
      <div className={s.main} style={{ flex: 1 }}>
        <div className={s.bar}>{REASONS.map(r => <button key={r} type="button" className={cx(s.btn, note.startsWith(r) && s.on)} onClick={() => setNote(r)}>{r}</button>)}</div>
        <label className={s.field}>In your words, for Sales<textarea className={s.in} rows={2} maxLength={400} value={note} onChange={e => setNote(e.target.value)} /></label>
        <h3 className={s.h3}>What can we make instead?</h3>
        <FinishChooser submissionId={submissionId} seq={item.item_sequence} material={item.material} forWhat={where(product, item.part)} pieces={qty ?? 0} options={options} onChange={setOptions} urls={urls} onUrl={(p, u) => setUrls(x => ({ ...x, [p]: u }))} max={1} />
      </div>
    </Dialog>
  )
}

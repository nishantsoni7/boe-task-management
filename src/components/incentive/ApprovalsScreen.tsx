'use client'

// Approvals, for the person who approves incentive details. Everything waiting is one list, longest waiting first. Each
// note says what to look at (a flag), whether it is clean, and what approving would do. The approver may correct the
// client kind, new or repeat, and enter short payment, then approve; or return it with words; or approve all the clean
// ones at once after seeing the list. The database door decides everything that matters.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { IncentivesLayout } from '@/components/layout/IncentivesLayout'
import { LoadingScreen } from '@/components/ui/atoms'
import { useIncentiveSession } from '@/hooks/useIncentiveSession'
import { amountInputProblem } from '@/lib/currency'
import { formatPaise, monthLabel, rupeesToPaise } from '@/lib/incentive/format'
import type { ApprovalRow } from '@/lib/incentive/approvalsView'
import { approveCleanOrders, decideNote, fetchApprovals, incentiveApprovalsKey } from './incentiveClient'
import s from './incentive.module.css'

export default function ApprovalsScreen() {
  const { profile, loading, signOut } = useIncentiveSession()
  const queryClient = useQueryClient()
  const q = useQuery({ queryKey: incentiveApprovalsKey, queryFn: fetchApprovals, enabled: !!profile, staleTime: 15_000, retry: false })
  const [open, setOpen] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  const rows = useMemo(() => q.data ?? [], [q.data])
  const clean = rows.filter(r => r.clean)
  const blocked = rows.filter(r => r.blocked)
  const look = rows.filter(r => !r.clean && !r.blocked)

  if (loading) return <LoadingScreen />

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['incentive'] })
  }

  async function approveAllClean() {
    setBusy(true); setBanner(null)
    try {
      const results = await approveCleanOrders(clean.map(r => r.order_id))
      const done = results.filter(r => r.ok).length
      const skipped = results.filter(r => !r.ok)
      setBanner(skipped.length
        ? { tone: 'err', text: `${done} approved. ${skipped.length} not approved: ${skipped.map(x => x.message).filter(Boolean).join(' ')}` }
        : { tone: 'ok', text: `${done} ${done === 1 ? 'order' : 'orders'} approved.` })
      setConfirming(false)
      await refresh()
    } catch (e) {
      setBanner({ tone: 'err', text: e instanceof Error ? e.message : 'That could not be done. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <IncentivesLayout profile={profile} title="Approvals" subtitle="Approving fixes the client kind, the month and the value of an order" onSignOut={signOut}>
      <div className={s.page}>
        {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Loading what is waiting for you…</p></div></div>}
        {q.isError && (
          <div className={s.panel}><div className={s.stateBox}>
            <h2>We could not load the approvals</h2>
            <p>{q.error instanceof Error ? q.error.message : 'Please try again.'}</p>
            <button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => q.refetch()}>Try again</button>
          </div></div>
        )}
        {banner && <div className={`${s.banner} ${banner.tone === 'err' ? s.bannerWarn : ''}`} role="status">{banner.text}</div>}

        {q.data && (
          <>
            <div className={s.kpiRow} role="group" aria-label="Summary">
              <div className={`${s.panel} ${s.kpi}`}><b className={s.num}>{rows.length}</b><span>Waiting for you</span></div>
              <div className={`${s.panel} ${s.kpi}`}><b className={s.num} style={{ color: '#276247' }}>{clean.length}</b><span>Clean, nothing to check</span></div>
              <div className={`${s.panel} ${s.kpi}`}><b className={s.num} style={{ color: '#805B0D' }}>{look.length}</b><span>Need a closer look</span></div>
              <div className={`${s.panel} ${s.kpi}`}><b className={s.num} style={{ color: '#A12438' }}>{blocked.length}</b><span>Cannot be approved yet</span></div>
            </div>

            {clean.length > 0 && !confirming && (
              <div><button className={`${s.btn} ${s.btnPrimary}`} type="button" onClick={() => setConfirming(true)}>Approve {clean.length} clean {clean.length === 1 ? 'order' : 'orders'}</button></div>
            )}
            {confirming && (
              <section className={`${s.panel} ${s.confirm}`} aria-label="Confirm approving the clean orders">
                <b>Approve these {clean.length} orders?</b>
                <ul>{clean.map(r => <li key={r.order_id}>{r.order_number} · {r.salesperson_name} · {r.client_name} · {formatPaise(r.order_value_paise)}</li>)}</ul>
                <div className={s.small}>Only orders with no flag are included. Each is approved as it stands, and the month and value are fixed.</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy} onClick={approveAllClean}>{busy ? 'Approving…' : `Yes, approve ${clean.length}`}</button>
                  <button className={s.btn} type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
                </div>
              </section>
            )}

            {rows.length === 0 ? (
              <div className={s.panel}><div className={s.stateBox}><h2>Nothing is waiting for you</h2><p>When a salesperson sends the details of an order, it appears here.</p></div></div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {rows.map(r => (
                  <QueueCard key={r.order_id} row={r} isOpen={open === r.order_id} onToggle={() => setOpen(open === r.order_id ? null : r.order_id)} onDone={async text => { setBanner({ tone: 'ok', text }); setOpen(null); await refresh() }} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </IncentivesLayout>
  )
}

function QueueCard({ row, isOpen, onToggle, onDone }: { row: ApprovalRow; isOpen: boolean; onToggle: () => void; onDone: (text: string) => Promise<void> }) {
  return (
    <section className={`${s.queueCard} ${isOpen ? s.queueCardOn : ''}`} aria-label={`Order ${row.order_number}`}>
      <button className={s.queueHead} type="button" aria-expanded={isOpen} onClick={onToggle}>
        <div className={s.queueMain}>
          <div className={s.orderTop}><span className={s.orderCode}>{row.order_number} · {row.salesperson_name}</span><span className={`${s.payAmt} ${s.num}`}>{formatPaise(row.order_value_paise)}</span></div>
          <div className={s.orderClient}>{row.client_name}</div>
          <div className={s.chipRow}>
            {row.clean ? <span className={`${s.chip} ${s.cDone}`}>Clean</span> : row.flags.map(f => <span key={f.code} className={`${s.chip} ${f.level === 'block' ? s.cBlock : s.cWait}`}>{FLAG_SHORT[f.code]}</span>)}
          </div>
        </div>
      </button>
      {isOpen && <Detail row={row} onDone={onDone} />}
    </section>
  )
}

const FLAG_SHORT: Record<string, string> = {
  no_value: 'No value yet', commission_incomplete: 'Commission amount missing', kind_unknown: 'Client type not in the rules', no_rules: 'No rules for the month',
  help_waiting: 'Waiting for the senior', no_month: 'Month unknown', commission_unknown: 'Commission not answered', value_before_discount: 'Value before discount',
  repeat_mismatch: 'New or repeat looks off', help_declined: 'Senior did not help', no_payment: 'No payment confirmed',
}

function Detail({ row, onDone }: { row: ApprovalRow; onDone: (text: string) => Promise<void> }) {
  const [kind, setKind] = useState(row.client_kind ?? '')
  const [repeat, setRepeat] = useState<'new' | 'repeat'>(row.client_repeat ?? row.resolved_repeat)
  const [short, setShort] = useState(row.short_payment_paise ? String(row.short_payment_paise / 100) : '')
  const [shortNote, setShortNote] = useState(row.short_payment_note ?? '')
  const [returnNote, setReturnNote] = useState('')
  const [busy, setBusy] = useState<'approve' | 'return' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const kinds = row.kinds.some(k => k.id === row.client_kind) || !row.client_kind ? row.kinds : [{ id: row.client_kind, label: row.client_kind.replace(/_/g, ' '), description: null }, ...row.kinds]

  async function approve() {
    setError(null)
    const problem = short.trim() ? amountInputProblem(short) : null
    if (problem) { setError(`Short payment: ${problem}`); return }
    const paise = short.trim() ? rupeesToPaise(short) : 0
    setBusy('approve')
    try {
      await decideNote(row.order_id, {
        approve: true,
        adjust: { clientKind: kind || undefined, clientRepeat: repeat, shortPaymentPaise: paise ?? 0, shortPaymentNote: shortNote.trim() || null },
      })
      await onDone(`Order ${row.order_number} approved.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be approved. Please try again.')
      setBusy(null)
    }
  }

  async function sendBack() {
    setError(null)
    if (returnNote.trim().length < 3) { setError('Say what to fix, in a few words.'); return }
    setBusy('return')
    try {
      await decideNote(row.order_id, { approve: false, note: returnNote.trim() })
      await onDone(`Order ${row.order_number} returned to ${row.salesperson_name ?? 'the salesperson'}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That could not be returned. Please try again.')
      setBusy(null)
    }
  }

  const eff = row.effect
  return (
    <div className={s.detail}>
      <div className={s.evidence}>
        <a className={s.btn} href={`/orders/${row.order_id}`} target="_blank" rel="noopener noreferrer">Open the order</a>
        <a className={s.btn} href={`/orders/${row.order_id}/payment-plan`} target="_blank" rel="noopener noreferrer">Payments</a>
      </div>

      {row.flags.length > 0 && (
        <div className={s.flags} role="list" aria-label="What to look at">
          {row.flags.map(f => <div key={f.code} role="listitem" className={`${s.banner} ${f.level === 'block' ? s.bannerErr : s.bannerWarn}`}><span>{f.text}</span></div>)}
        </div>
      )}

      <div>
        <div className={s.fact}><span className={s.factK}>Order value</span><span className={`${s.factV} ${s.num}`}>{formatPaise(row.order_value_paise)}</span>
          <span className={s.factN}>{row.value_basis === 'pi_subtotal' ? 'The PI’s products minus discount' : 'The order’s own product value'}{row.commission_paise != null && row.product_value_paise != null ? `, less ${formatPaise(row.commission_paise)} middleman commission from ${formatPaise(row.product_value_paise)}` : ''}.</span></div>
        <div className={s.fact}><span className={s.factK}>Counts in</span><span className={s.factV}>{row.live_sales_month ? monthLabel(row.live_sales_month) : 'Unknown'}</span>
          <span className={s.factN}>{row.first_advance_date ? `First advance paid ${row.first_advance_date}.` : 'No confirmed payment yet.'} Fixed once you approve.</span></div>
        <div className={s.fact}><span className={s.factK}>Senior help</span><span className={s.factV}>{row.assisted_by ? row.assisted_by_name ?? 'A senior' : 'None'}</span>
          {row.assisted_by && <span className={s.factN}>{row.assist_response === 'confirmed' ? `${row.assisted_by_name ?? 'The senior'} confirmed.` : row.assist_response === 'declined' ? `${row.assisted_by_name ?? 'The senior'} said they did not help, so it counts as unassisted.` : 'Not answered yet.'}</span>}</div>
        <div className={s.fact}><span className={s.factK}>Earlier orders with this client’s name</span><span className={`${s.factV} ${s.num}`}>{row.earlier_orders_same_client}</span><span className={s.factN}>A hint for new or repeat, matched by name only.</span></div>
      </div>

      <div className={s.field}>
        <label htmlFor={`kind-${row.order_id}`}>Client kind</label>
        <select id={`kind-${row.order_id}`} className={s.input} value={kind} onChange={e => setKind(e.target.value)}>
          {kinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
      </div>
      <div className={s.field}>
        <span style={{ fontSize: 13, fontWeight: 600 }} id={`rep-${row.order_id}`}>New or repeat</span>
        <div className={s.segRow} role="radiogroup" aria-labelledby={`rep-${row.order_id}`}>
          {(['new', 'repeat'] as const).map(r => (
            <button key={r} type="button" role="radio" aria-checked={repeat === r} className={`${s.option} ${repeat === r ? s.optionOn : ''}`} onClick={() => setRepeat(r)}><span className={s.optionName}>{r === 'new' ? 'New' : 'Repeat'}</span></button>
          ))}
        </div>
      </div>
      <div className={s.field}>
        <label htmlFor={`short-${row.order_id}`}>Short payment, in rupees (only if the client paid less than agreed)</label>
        <input id={`short-${row.order_id}`} className={s.input} inputMode="decimal" value={short} onChange={e => setShort(e.target.value)} placeholder="0" />
        {short.trim() && <input className={s.input} aria-label="Why the client paid less" value={shortNote} maxLength={300} onChange={e => setShortNote(e.target.value)} placeholder="Why (a few words)" />}
      </div>

      {eff && (
        <div className={s.effect} aria-label="What approving does">
          <b>What approving does.</b>{' '}
          {eff.salesperson?.amountPaise != null ? <>{eff.salesperson.name ?? 'The salesperson'} earns about <b className={s.num}>{formatPaise(eff.salesperson.amountPaise)}</b> on this order.</> : <>{eff.salesperson?.name ?? 'The salesperson'}’s figure cannot be worked out yet.</>}
          {eff.helper && <> {eff.helper.name ?? 'The senior'} gets <b className={s.num}>{formatPaise(eff.helper.creditPaise)}</b> credit towards their band; {eff.helper.bandWith === eff.helper.bandWithout ? <>their band stays at <b>{eff.helper.bandWith}</b></> : <>their band moves from <b>{eff.helper.bandWithout}</b> to <b>{eff.helper.bandWith}</b></>}.</>}
        </div>
      )}

      {error && <div className={`${s.banner} ${s.bannerErr}`} role="alert">{error}</div>}

      <button className={`${s.btn} ${s.btnPrimary}`} type="button" disabled={busy != null || row.blocked} onClick={approve}>{busy === 'approve' ? 'Approving…' : row.blocked ? 'Cannot approve yet' : 'Approve'}</button>
      <div className={s.field}>
        <label htmlFor={`ret-${row.order_id}`}>Or return it, and say what to fix</label>
        <textarea id={`ret-${row.order_id}`} className={s.textarea} value={returnNote} maxLength={500} onChange={e => setReturnNote(e.target.value)} placeholder="For example: this client is a reseller, please correct" />
      </div>
      <button className={s.btn} type="button" disabled={busy != null} onClick={sendBack}>{busy === 'return' ? 'Returning…' : `Return to ${row.salesperson_name ?? 'the salesperson'}`}</button>
    </div>
  )
}

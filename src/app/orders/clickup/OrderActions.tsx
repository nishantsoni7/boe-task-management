'use client'

// What a person can DO on a Draft Order (owner, 16 Dec 2026): move it to another status, and run its payments and
// dispatch. The payments are the Payment plan every old order has (BDPI), found by the order number: one uploaded
// earlier under "Old orders (BDPI)" shows here too, and Finance's receipts for the old order number count by themselves.

import { useState } from 'react'
import { AppLink } from '@/components/ui/AppLink'
import { DRAFT_STATUS_TABS, isOpenDraft, type DraftOrder } from '@/lib/orders/clickupDrafts'
import { oldOrderPiHref } from '@/lib/orders/submissionWorkflow'
import OrderPaymentPlan from '../[id]/OrderPaymentPlan'
import { callDrafts } from './callDrafts'
import styles from './clickupDrafts.module.css'

export function StatusControl({ order, onChanged }: { order: DraftOrder; onChanged: () => void }) {
  const [to, setTo] = useState(order.status)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const known = DRAFT_STATUS_TABS.some(t => t.key === order.status)

  const save = async () => {
    setBusy(true)
    setProblem(null)
    const r = await callDrafts(`/api/orders/clickup-drafts/${order.id}/status`, { from: order.status, to })
    setBusy(false)
    if (r.ok) onChanged()
    else setProblem(r.message)
  }

  return (
    <div className={styles.statusControl}>
      <label className="opp-field">
        <span>Change status</span>
        <select className="boe-input" value={to} disabled={busy} onChange={e => setTo(e.target.value)}>
          {!known && <option value={order.status}>{order.status || '—'}</option>}
          {DRAFT_STATUS_TABS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
      </label>
      {to !== order.status && (
        <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save status'}</button>
      )}
      {problem && <p className="opp-warn" role="alert">{problem}</p>}
    </div>
  )
}

/** Nothing for a closed order that never had a plan: there is nothing left to send. */
export function PaymentSection({ order, onStarted }: { order: DraftOrder; onStarted: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [notes, setNotes] = useState<string[]>([])

  const start = async () => {
    setBusy(true)
    setProblem(null)
    const r = await callDrafts<{ notes: string[] }>(`/api/orders/clickup-drafts/${order.id}/payment-plan`, {})
    setBusy(false)
    if (!r.ok) { setProblem(r.message); return }
    setNotes(r.body.notes)
    onStarted()
  }

  if (order.bdpi) {
    return (
      <section aria-label="Payments and dispatch">
        <div className={styles.planHead}>
          <h3 className={styles.cardTitle}>Payments and dispatch</h3>
          <AppLink href={`/orders/bdpi/${order.bdpi.id}`} className="opp-link">{order.bdpi.bdpi_no}</AppLink>
        </div>
        {notes.map(n => <p key={n} className="opp-note">{n}</p>)}
        <OrderPaymentPlan orderId={order.bdpi.id} submissionId={null} bdpiId={order.bdpi.id} canEdit isAdmin />
      </section>
    )
  }
  if (!isOpenDraft(order.status)) return null

  const saved = order.sheet?.state === 'saved'
  const waiting = !order.sheet || order.sheet.state === 'waiting'
  return (
    <section className={styles.card} aria-label="Payments and dispatch">
      <h3 className={styles.cardTitle}>Payments and dispatch</h3>
      {saved && !problem && <p className="opp-note">Plan what leaves in each lot, what the client pays before it, and mark lots as dispatched.</p>}
      {waiting && <p className="opp-note">This can start once the products are saved.</p>}
      {problem && <p className="opp-warn" role="alert">{problem}</p>}
      {((!saved && !waiting) || problem) && (
        <p className="opp-note">
          {saved ? 'If this order has another Excel, choose it above and try again. Or correct' : 'The products of this order could not be read. Correct'} the PI and upload it
          under <AppLink href="/orders/bdpi" className="opp-link">Sample BDPI</AppLink> with order number {order.order_no ?? '—'}: it then shows here.
        </p>
      )}
      {saved && (
        <div><button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={() => void start()}>{busy ? 'Starting…' : 'Start payments and dispatch'}</button></div>
      )}
      {order.order_no && (
        <>
          <p className="opp-note">Or run it as a Confirmed Order: upload its PI here. Once it is approved, use Change Order number to make it {order.order_no}.</p>
          <div><AppLink href={oldOrderPiHref(order.order_no)} className="boe-btn boe-btn-secondary">Upload its PI</AppLink></div>
        </>
      )}
    </section>
  )
}

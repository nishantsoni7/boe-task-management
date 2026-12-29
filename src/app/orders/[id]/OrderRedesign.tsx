'use client'

// THE ORDER PAGE'S FACTS LINE (header) AND ITS REFERENCE CARD (price, dates, terms, client).
//
// PAGE-OWNED PRESENTATION, like OrderWorkspace.tsx beside it. Every component is a function of its props: nothing here
// fetches, writes or authorizes. The words come from the page's own builders; the day arithmetic is orderDatesTimeline.

import { useState } from 'react'
import { FlaskConical, Package } from 'lucide-react'
import { STATUS_PILL_TONE, OrderAddressesDialog } from './OrderWorkspace'
import { dueCountdownLabel, uploadGapLabel, type OrderDatesTimeline } from '@/lib/orders/orderDatesTimeline'
import type { OrderFactRow, OrderSummaryView, WorkspaceTone } from '@/lib/orders/orderWorkspace'
import type { OrderBarGates } from '@/lib/orders/orderBarGates'
import type { OrderInternalDetailRow } from '@/lib/orders/orderInternalDetailsView'
import type { CommercialLine } from '@/lib/orders/orderCommercial'
import { withoutZeroPaise } from '@/lib/orders/orderPageLayout'
import type { ClientDetails } from '@/app/orders/drafts/[submissionId]/piDetailView'
import type { SectionKey } from './OrderDetailSections'
import styles from './orderPage.module.css'

export const ERP_STAGE_LABEL = 'ERP'
export const PRODUCTION_STAGE_LABEL = 'Production'
export const ORDER_TYPE_STAGE_LABEL = 'Order type'
export const SAMPLE_ORDER_BADGE = 'Sample order'
export const FULL_ORDER_BADGE = 'Full order'

/**
 * THE FACTS THAT DECIDE WHETHER PRODUCTION CAN START, IN ONE LINE under the order number (owner-approved mock-up,
 * 29 Dec 2026). Production is the order's own status, changed from Change status and never from here. Red is for a
 * late or missing due date, a short advance and a sample order; the words carry it, the colour only agrees. The
 * Advance opens the Payment section.
 */
export function OrderStatusStrip({ erp, production, isSample, sampleLabel, fullNote = null, bar }: {
  erp: { label: string; tone: WorkspaceTone; line: string | null }
  production: { label: string; tone: WorkspaceTone }
  isSample: boolean
  /** The exact sample wording (sampling needed / sample order only), shown as a tooltip. */
  sampleLabel: string | null
  /** A short note beside "Full order" (for example "sampling first"). */
  fullNote?: string | null
  bar: OrderBarGates & { onOpen: (section: SectionKey) => void }
}) {
  const status = (label: string, tone: WorkspaceTone) => (
    <b><i className={styles.dot} style={{ background: STATUS_PILL_TONE[tone].fg }} aria-hidden="true" />{label}</b>
  )
  const { due, advance } = bar
  return (
    <section className={styles.facts} aria-label="Order at a glance">
      <div className={styles.fact}><span>{PRODUCTION_STAGE_LABEL}</span>{status(production.label, production.tone)}</div>
      <div className={styles.fact} title={erp.line ?? undefined}><span>{ERP_STAGE_LABEL}</span>{status(erp.label, erp.tone)}</div>
      <div className={styles.fact} data-tone={due.late || !due.date ? 'red' : undefined}>
        <span>Due</span>
        <b>{due.date ?? 'Not set'}{due.countdown && <em>{due.countdown}</em>}</b>
      </div>
      <button type="button" className={styles.fact} data-tone={advance.chip?.tone} aria-label={`Advance: ${advance.label}. Open the details.`} title={advance.label} onClick={() => bar.onOpen('pay')}>
        <span>Advance</span>
        <b>{advance.value}{advance.chip && <em>{advance.chip.text}</em>}</b>
      </button>
      <div className={styles.fact} data-tone={isSample ? 'red' : undefined} title={sampleLabel ?? undefined}>
        <span>{ORDER_TYPE_STAGE_LABEL}</span>
        <b>{isSample ? SAMPLE_ORDER_BADGE : FULL_ORDER_BADGE}{!isSample && fullNote && <em>{fullNote}</em>}</b>
      </div>
    </section>
  )
}

/**
 * THE ORDER TYPE, as the Order page's strip draws it and the PI's top card
 * repeats it: a sample order in red with a pulsing dot, a full order quiet.
 */
export function OrderTypeValue({ isSample, fullNote = null }: { isSample: boolean; fullNote?: string | null }) {
  return isSample ? (
    <span className="order-stage-sample">
      <span className="order-sample-dot" aria-hidden="true" />
      <FlaskConical size={14} strokeWidth={2.2} aria-hidden="true" />
      {SAMPLE_ORDER_BADGE}
    </span>
  ) : (
    <span className="order-stage-full">
      <Package size={14} strokeWidth={2} aria-hidden="true" />
      {FULL_ORDER_BADGE}{fullNote ? ` · ${fullNote}` : ''}
    </span>
  )
}

export const REFERENCE_TITLE = 'Price, dates, terms and client'
export const GENERAL_TERMS_TITLE = 'General terms'
export const GENERAL_TERMS_EMPTY = 'No general terms are recorded on the PI.'

/** The price lines, with the Order value large at the foot. Every amount arrives formatted; nothing is added up here. */
function PriceBreakdown({ lines }: { lines: readonly CommercialLine[] }) {
  const value = (l: CommercialLine) => (
    <>
      {l.sign && <><span aria-hidden="true">{l.sign}</span><span className="order-sr-only">{l.sign === '−' ? 'less ' : 'plus '}</span></>}
      {withoutZeroPaise(l.value)}
    </>
  )
  const total = lines.find(l => l.role === 'final')
  return (
    <section aria-label="Price breakdown">
      <h2 className={styles.title}>Price breakdown</h2>
      <dl className={styles.rows}>
        {lines.filter(l => l !== total).map(l => (
          <div key={l.key} className={styles.row} data-role={l.role}>
            <dt>{l.label}{l.note && <small>{l.note}</small>}</dt>
            <dd data-muted={l.kind === 'missing' || undefined}>{value(l)}</dd>
          </div>
        ))}
      </dl>
      {total && <div className={styles.sum}><span>{total.label}{total.note && <small> {total.note}</small>}</span><strong>{value(total)}</strong></div>}
    </section>
  )
}

/**
 * PRICE | DATES AND TERMS | CLIENT AND SALE AND GENERAL TERMS: what is looked up rather than worked on, in one card
 * low on the page (owner-approved mock-up, 29 Dec 2026). Payment terms are in Payment and the sample choice is in
 * Approvals, so neither is repeated. A restricted commission still says "Restricted".
 */
export function OrderReferenceCard({ lines, dates, timeline, overdue, terms, view, client, generalTerms, loading = false }: {
  lines: readonly CommercialLine[]
  dates: { confirm: string | null; upload: string | null; approved: string | null; due: string | null
    /** The version in force, when it is not the first: "PI V4", and when it was approved. */
    inForce: { label: string; approvedAt: string } | null }
  timeline: OrderDatesTimeline
  overdue: boolean
  terms: readonly OrderInternalDetailRow[]
  view: OrderSummaryView
  /** The approved PI's client, or null while it has not been read. */
  client: ClientDetails | null
  generalTerms: readonly string[]
  /** The PI behind the Order has not been read yet. */
  loading?: boolean
}) {
  const [addressesOpen, setAddressesOpen] = useState(false)
  const stops: { key: string; label: string; value: string; step: 'done' | 'waiting' | 'due' | 'late' }[] = [
    { key: 'confirm', label: 'Confirmed', value: dates.confirm ?? 'Not available', step: dates.confirm ? 'done' : 'waiting' },
    { key: 'upload', label: 'First PI uploaded', value: dates.upload ?? 'Not available', step: dates.upload ? 'done' : 'waiting' },
    { key: 'approved', label: 'First PI approved', value: dates.approved ?? 'Awaiting', step: dates.approved ? 'done' : 'waiting' },
    ...(dates.inForce ? [{ key: 'in-force', label: `${dates.inForce.label} approved`, value: dates.inForce.approvedAt, step: 'done' as const }] : []),
    { key: 'due', label: 'Due', value: dates.due ?? 'Not set', step: overdue ? 'late' : 'due' },
  ]
  const factRow = (r: OrderFactRow) => (
    <div key={r.key} className={styles.row}>
      <dt>{r.label}</dt>
      <dd data-muted={r.missing || undefined}>
        {r.key === 'client' && client
          ? <button type="button" className={styles.link} onClick={() => setAddressesOpen(true)} aria-haspopup="dialog" title="Shipping and billing details">{r.value}</button>
          : r.value}
        {r.detail && <small> {r.detail}</small>}
      </dd>
    </div>
  )
  return (
    <div className={`${styles.card} ${styles.ref}`} role="group" aria-label={REFERENCE_TITLE} aria-busy={loading || undefined}>
      <PriceBreakdown lines={lines} />
      <section aria-label="Dates and terms">
        <div className={styles.head}>
          <h2 className={styles.title}>Dates</h2>
          {timeline.daysToDue !== null && <span className={styles.pill} data-tone={timeline.daysToDue < 0 ? 'red' : undefined}>{dueCountdownLabel(timeline.daysToDue)}</span>}
        </div>
        <ol className={styles.dates}>
          {stops.map(s => (
            <li key={s.key} data-step={s.step}>
              <span>{s.label}{s.key === 'upload' && timeline.gapFlagged && timeline.uploadGapDays !== null && <em role="note">{uploadGapLabel(timeline.uploadGapDays)}</em>}</span>
              <b>{s.value}</b>
            </li>
          ))}
        </ol>
        <h2 className={`${styles.title} ${styles.again}`}>Terms</h2>
        <dl className={styles.rows}>
          {loading ? <div className={styles.row} role="status"><dt>Loading the PI’s terms…</dt></div> : terms.map(r => (
            <div key={r.key} className={styles.row}><dt>{r.label}</dt><dd data-muted={r.muted || undefined}>{r.value}</dd></div>
          ))}
        </dl>
      </section>
      <section aria-label="Client and general terms">
        <h2 className={styles.title}>Client and sale</h2>
        <dl className={styles.rows}>{[...view.client.rows, ...view.sales.rows].map(factRow)}</dl>
        <h2 className={`${styles.title} ${styles.again}`}>{GENERAL_TERMS_TITLE}</h2>
        {loading ? <p className={styles.quiet}>Loading…</p>
          : generalTerms.length === 0 ? <p className={styles.quiet} style={{ marginTop: 7 }}>{GENERAL_TERMS_EMPTY}</p>
          : <ul className={styles.points}>{generalTerms.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      </section>
      {addressesOpen && <OrderAddressesDialog client={client} onClose={() => setAddressesOpen(false)} />}
    </div>
  )
}

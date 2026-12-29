'use client'

// PI CHANGES, ONE CARD (owner-approved mock-up, 29 Dec 2026). It replaced three stacked notices:
// what waits for the approver on top, what is with Operations under it, then one list of every
// change. When nothing waits it is one line, so PI history is always in the same place.
// PRESENTATION ONLY: which rows exist and which buttons a reader gets is the page's answer.

import type { ReactNode } from 'react'
import {
  REAPPROVE_REVISION_CONFIRM, REAPPROVE_REVISION_LABEL, REAPPROVE_REVISION_NOTE, REVIEW_PI_CHANGES_LABEL,
  REVIEW_REVISION_LABEL, revisionStage, type PiVersionView,
} from '@/lib/orders/orderPiVersions'
import { PI_VERSIONS_HISTORY_LABEL } from '@/lib/orders/orderDocumentsPanel'
import styles from './orderPage.module.css'

export const PI_CHANGES_TITLE = 'PI changes'

export type WaitingPi = {
  version: PiVersionView
  /** Passing it also closes the version Operations has not answered (unansweredVersionWarning). */
  warning: string | null
  approverInactive: boolean
  /** The approver's review; absent for a reader who may not decide. */
  onReview?: () => void
  /** The operations reviewer's own review of a revision staged under the older rule. */
  onOperationsReview?: () => void
  /** Opens the uploaded workbook, when the version is one. */
  onOpenWorkbook?: () => void
  reapprove?: { confirming: boolean; busy: boolean; error: string | null; onStart: () => void; onConfirm: () => void; onCancel: () => void }
}

export type LivePi = {
  versionNumber: number
  reason: string | null
  /** "Saksham, 25 Dec 2026, 03:53 pm". */
  changedLine: string | null
  /** Who shared it, what Operations said, or what Sales must do. */
  detail: string | null
  /** The approver's comment or the salesperson's reply. */
  sent: { head: string; comment: string } | null
  pill: { label: string; tone: 'neutral' | 'amber' | 'red' }
  thread: ReactNode
  actions: ReactNode
}

export function OrderPiChangesCard({ id, standing, history, notice, waiting = null, live = null, children }: {
  /** The notification and action-queue links land here. */
  id?: string
  /** One short line beside the heading: "Operations last accepted V2", or why there is no PI. */
  standing: string | null
  history?: { count: number; onOpen: () => void }
  /** The outcome of the last proposal, said once. */
  notice: string | null
  waiting?: WaitingPi | null
  live?: LivePi | null
  /** The list of changes. */
  children?: ReactNode
}) {
  return (
    <section className={styles.card} id={id} aria-label={PI_CHANGES_TITLE}>
      <div className={`${styles.head} ${styles.piHead}`}>
        <h2 className={styles.title}>{PI_CHANGES_TITLE}</h2>
        {standing && <span className={styles.quiet}>{standing}</span>}
        {history && (
          <div className={styles.right}>
            <button type="button" className={styles.link} onClick={history.onOpen} aria-haspopup="dialog">
              {PI_VERSIONS_HISTORY_LABEL}{history.count > 0 ? ` (${history.count})` : ''}
            </button>
          </div>
        )}
        {notice && <p role="status" style={{ flexBasis: '100%' }}>{notice}</p>}
      </div>
      {waiting && <WaitingRow {...waiting} />}
      {live && (
        <div className={styles.ver} data-pi-live="true">
          <span className={styles.verNo}>V{live.versionNumber}</span>
          <div className={styles.verText}>
            <p>{live.reason ?? (live.versionNumber > 1 ? 'No reason was given.' : 'First PI of this Order.')}</p>
            <small>{[live.changedLine, live.detail].filter(Boolean).join('. ')}</small>
            {live.sent && <p className={styles.said} data-sent-back="true"><b>{live.sent.head}</b>“{live.sent.comment}”</p>}
            {live.thread}
          </div>
          <span className={styles.pill} data-tone={live.pill.tone}>{live.pill.label}</span>
          {live.actions && <div className={styles.verActions}>{live.actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

function WaitingRow({ version: v, warning, approverInactive, onReview, onOperationsReview, onOpenWorkbook, reapprove }: WaitingPi) {
  const yours = !!onOperationsReview || (!!onReview && v.status === 'pending') || (!!reapprove && v.status === 'admin_approved')
  return (
    <div className={styles.ver} data-now="true" data-pi-waiting="true">
      <span className={styles.verNo}>V{v.versionNumber}</span>
      <div className={styles.verText}>
        <p>{v.revisionReason ?? 'No reason was given.'}</p>
        <small>{[`${v.uploadedBy}, ${v.uploadedAt}`, v.decisionLine].filter(Boolean).join('. ')}</small>
        {approverInactive && <p className={styles.verNote}>{revisionStage(v, true)?.owner}</p>}
        {warning && <p className={styles.verNote}>{warning}</p>}
        {onOpenWorkbook && <button type="button" className={styles.link} onClick={onOpenWorkbook}>{v.workbookName ?? `Open ${v.label}`}</button>}
      </div>
      <span className={styles.pill} data-tone="amber">
        {yours ? 'Waiting for you' : v.status === 'pending' ? 'Waiting for Admin' : 'Waiting for Operations'}
      </span>
      <div className={styles.verActions}>
        {onOperationsReview && <button type="button" className="boe-btn boe-btn-primary" onClick={onOperationsReview}>{REVIEW_REVISION_LABEL(v.versionNumber)}</button>}
        {onReview && v.status === 'pending' && <button type="button" className="boe-btn boe-btn-primary" onClick={onReview}>{REVIEW_PI_CHANGES_LABEL}</button>}
        {reapprove && !reapprove.confirming && <button type="button" className="boe-btn boe-btn-primary" onClick={reapprove.onStart}>{REAPPROVE_REVISION_LABEL(v.versionNumber)}</button>}
      </div>
      {reapprove?.confirming && (
        <div className={styles.confirm} role="group" aria-label={REAPPROVE_REVISION_LABEL(v.versionNumber)}>
          <p>{REAPPROVE_REVISION_NOTE(v.versionNumber)}</p>
          <div>
            <button type="button" className="boe-btn boe-btn-primary" disabled={reapprove.busy} onClick={reapprove.onConfirm}>{REAPPROVE_REVISION_CONFIRM}</button>
            <button type="button" className="boe-btn boe-btn-ghost" disabled={reapprove.busy} onClick={reapprove.onCancel}>Cancel</button>
          </div>
        </div>
      )}
      {reapprove?.error && <p className={styles.problem} role="alert">{reapprove.error}</p>}
    </div>
  )
}

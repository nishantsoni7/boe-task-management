'use client'

// The Payroll dashboard's row controls: one text action, icon buttons for the
// rest, and an icon for Attention that opens the detail rather than printing it
// into the cell.
//
// Why these live outside page.tsx: a table row's controls are a rendering
// contract worth asserting ("a locked row shows Unlock as an icon and nothing
// else", "no row carries the words Lock Payroll"), and none of that is testable
// while it is buried inside a page component that opens with a session fetch.
// Every component here is deliberately hook-free, so a test can call it as a
// plain function and check the wiring as well as the markup.
//
// Nothing here decides what a row may do — payrollRowActions() and
// payrollAttention() do, and they are shared with the tests.

import { AlertTriangle, Eye, History, Lock, RefreshCcw, RefreshCw, Trash2, Unlock } from 'lucide-react'
import { colors } from '@/lib/tokens'
import { PayrollModal } from '@/components/payroll/PayrollModal'
import { PhoneHeaderMenu } from '@/components/layout/PhoneHeaderMenu'
import {
  PAYROLL_ACTION_LABELS,
  PAYROLL_ATTENTION_ARIA_LABEL,
  PAYROLL_ROW_ACTION_PRESENTATION,
  payrollRowActions,
  type PayrollAttentionDetail,
  type PayrollPeriodAction,
} from '@/lib/payroll/periodActions'
import type { PeriodStatus } from '@/lib/payroll/correctionRules'

/**
 * Row-scoped CSS, rendered once by the page.
 *
 * Colocated with the components it styles (unique `boe-payroll-` names) rather
 * than appended to the shared global stylesheet: hover, focus and disabled
 * states must ship with the row, and a hover rule cannot be written inline at
 * all. The 34px icon buttons themselves reuse .boe-record-action--icon from the
 * design system — this adds only what inline styles cannot express.
 */
export const PAYROLL_ROW_CSS = `
  .boe-payroll-row { transition: background 0.25s ease; }
  /* Subtle enough to read as "this row", not as a selection. */
  .boe-payroll-row:hover { background: #FBFAF8; }

  .boe-payroll-attention {
    -webkit-appearance: none;
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: 8px;
    cursor: pointer;
    transition: background 0.16s ease, border-color 0.16s ease;
  }
  .boe-payroll-attention:focus-visible { outline: 2px solid #B9472E; outline-offset: 2px; }

  .boe-payroll-attention--amber { background: rgba(196,138,26,0.14); border: 1px solid rgba(196,138,26,0.42); color: #805B0D; }
  .boe-payroll-attention--amber:hover { background: rgba(196,138,26,0.24); border-color: rgba(196,138,26,0.62); }

  .boe-payroll-attention--info { background: rgba(51,90,134,0.10); border: 1px solid rgba(51,90,134,0.34); color: #335A86; }
  .boe-payroll-attention--info:hover { background: rgba(51,90,134,0.18); border-color: rgba(51,90,134,0.52); }

  /* The actions cell never wraps — a row whose controls stack is a row whose
     height no longer matches its neighbours. The table scrolls inside its own
     card instead, which it already did. */
  .boe-payroll-actions { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; }

  /* The text action is sized to the 34px icon buttons beside it, so every
     control in the row shares one baseline. Written as a rule rather than an
     inline height on purpose — an inline min-height would outrank the mobile
     44px touch target in globals.css, and shrink the one control a thumb has to
     hit. */
  .boe-payroll-actions .boe-btn { min-height: 34px; padding: 0 14px; }

  @media (max-width: 767px) {
    /* Touch: the row keeps all of its controls, at a size a thumb can hit. */
    .boe-payroll-actions .boe-btn { min-height: 44px; }
    .boe-payroll-actions .boe-record-action--icon { width: 40px; min-width: 40px; min-height: 40px; }
    .boe-payroll-attention { width: 44px; height: 44px; }
    /* A run card on a phone: the one text action at full width. */
    .boe-payroll-phone-primary { display: flex; width: 100%; min-height: 44px; justify-content: center; }
  }
`

// ─── Row actions ──────────────────────────────────────────────────────────────

const ACTION_ICON: Record<PayrollPeriodAction, typeof RefreshCw> = {
  view:       Eye,
  generate:   RefreshCw,
  regenerate: RefreshCw,
  regenerate_today: RefreshCcw,
  lock:       Lock,
  unlock:     Unlock,
  delete:     Trash2,
}

/** Per-action colour for the icon buttons. Neutral unless the action says otherwise. */
const ICON_TONE: Partial<Record<PayrollPeriodAction, React.CSSProperties>> = {
  // Locking is the consequential one, so it reads darker than its neighbour.
  lock:   { color: '#303536' },
  // Reopening a finalised month is an amber decision, outlined not filled: the
  // one filled button in the row stays the primary action.
  unlock: { color: '#805B0D', borderColor: 'rgba(196,138,26,0.55)' },
  // The only destructive control on the page, and the only red one. Outlined
  // rather than filled for the same reason as Unlock — a filled red button in
  // every row would read as the thing to click.
  delete: { color: '#B42332', borderColor: 'rgba(180,35,50,0.42)' },
}

export type PayrollRowActionBarProps = {
  status: PeriodStatus
  /** True while a generation for this row is in flight. */
  isBusy: boolean
  /**
   * Whether the viewer may run payroll, not merely read it.
   *
   * Control Center can grant a named member access to the Payroll module; that
   * lets them open the results, not generate, lock or unlock a period. Those
   * stay admin-only in their API routes, so a member who saw the buttons would
   * only ever be shown a 403 — the row drops them instead. Defaults to true so
   * the existing admin call sites and the row tests are unchanged.
   */
  canManage?: boolean
  onGenerate: () => void
  /**
   * Regenerates the month under the Payroll Rules in force today instead of the ones
   * it was first generated with. Optional like onDelete: absent, the row does not offer it.
   */
  onRegenerateToday?: () => void
  onLock: () => void
  onUnlock: () => void
  onViewResults: () => void
  /**
   * Opens the deletion dialog. Optional so the existing call sites and the row
   * tests that predate deletion still compile; when it is absent the row simply
   * does not offer the action, which is the correct behaviour for any surface
   * that has not wired up the confirmation.
   */
  onDelete?: () => void
}

export function PayrollRowActionBar({
  status, isBusy, canManage = true, onGenerate, onRegenerateToday, onLock, onUnlock, onViewResults, onDelete,
}: PayrollRowActionBarProps) {
  const resolved = payrollRowActions(status)
  // A draft has nothing to read and nothing a non-admin may do, so it offers
  // no control at all rather than a View button that opens an empty period.
  const primary   = canManage ? resolved.primary : 'view'
  // Deletion is admin-only twice over — the API refuses a non-admin and the RPC
  // refuses them again — so a viewer without management rights never sees the
  // control, and neither does a surface that passed no handler for it.
  const secondary = canManage
    ? resolved.secondary.filter(a => (a !== 'delete' || onDelete != null) && (a !== 'regenerate_today' || onRegenerateToday != null))
    : []

  const run: Record<PayrollPeriodAction, () => void> = {
    view:       onViewResults,
    generate:   onGenerate,
    regenerate: onGenerate,
    regenerate_today: onRegenerateToday ?? (() => {}),
    lock:       onLock,
    unlock:     onUnlock,
    delete:     onDelete ?? (() => {}),
  }

  // Only the two engine actions are long-running, so only they show progress
  // and only they are blocked while one is in flight.
  const isRunning = (a: PayrollPeriodAction) => a === 'generate' || a === 'regenerate' || a === 'regenerate_today'

  const control = (action: PayrollPeriodAction, kind: 'primary' | 'secondary') => {
    const busy  = isBusy && isRunning(action)
    const label = PAYROLL_ACTION_LABELS[action]
    const Icon  = ACTION_ICON[action]

    if (PAYROLL_ROW_ACTION_PRESENTATION[action] === 'text') {
      return (
        <button
          key={action}
          type="button"
          onClick={run[action]}
          disabled={busy}
          aria-busy={busy || undefined}
          title={label}
          className={`boe-btn ${kind === 'primary' ? 'boe-btn-primary' : 'boe-btn-ghost'}`}
          style={{ whiteSpace: 'nowrap' }}
        >
          <Icon size={14} strokeWidth={2} aria-hidden="true" />
          {busy ? 'Working…' : label}
        </button>
      )
    }

    return (
      <button
        key={action}
        type="button"
        onClick={run[action]}
        disabled={busy}
        aria-busy={busy || undefined}
        // The icon carries no text, so the label has to reach both assistive
        // technology and a sighted user who does not recognise the glyph.
        aria-label={label}
        title={label}
        className="boe-record-action boe-record-action--icon"
        style={ICON_TONE[action]}
      >
        <Icon size={15} strokeWidth={2} aria-hidden="true" />
      </button>
    )
  }

  // Nothing to show: a read-only viewer looking at a draft period.
  if (!canManage && status === 'draft') {
    return <span style={{ fontSize: 12.5, color: '#686D6C' }}>—</span>
  }

  return (
    <div className="boe-payroll-actions">
      {control(primary, 'primary')}
      {secondary.map(a => control(a, 'secondary'))}
    </div>
  )
}

// ─── Phone card ───────────────────────────────────────────────────────────────
// On a phone a run is a card: the card itself opens the results (View), the
// one other primary action (Generate on a draft) is a full-width button, and
// the secondary actions (Regenerate, Lock, Unlock, Delete) sit in one ⋯ sheet.
// The same payrollRowActions() decides what is offered, with the same
// canManage / onDelete rules as the row above, so the two cannot disagree.

function phoneActions({ status, canManage = true, onDelete, onRegenerateToday }: Pick<PayrollRowActionBarProps, 'status' | 'canManage' | 'onDelete' | 'onRegenerateToday'>) {
  const resolved = payrollRowActions(status)
  const primary: PayrollPeriodAction = canManage ? resolved.primary : 'view'
  const secondary = canManage
    ? resolved.secondary.filter(a => (a !== 'delete' || onDelete != null) && (a !== 'regenerate_today' || onRegenerateToday != null))
    : []
  return { primary, secondary }
}

function runOf(p: PayrollRowActionBarProps): Record<PayrollPeriodAction, () => void> {
  return {
    view: p.onViewResults, generate: p.onGenerate, regenerate: p.onGenerate,
    regenerate_today: p.onRegenerateToday ?? (() => {}),
    lock: p.onLock, unlock: p.onUnlock, delete: p.onDelete ?? (() => {}),
  }
}

/** Phone: the run's primary action as a full-width button, unless it is View (the card opens the results). */
export function PayrollRowPhonePrimary(props: PayrollRowActionBarProps) {
  const { primary } = phoneActions(props)
  if (primary === 'view') return null
  const busy = props.isBusy && (primary === 'generate' || primary === 'regenerate')
  const Icon = ACTION_ICON[primary]
  return (
    <button
      type="button"
      onClick={runOf(props)[primary]}
      disabled={busy}
      aria-busy={busy || undefined}
      className="boe-btn boe-btn-primary boe-payroll-phone-primary"
    >
      <Icon size={14} strokeWidth={2} aria-hidden="true" />
      {busy ? 'Working…' : PAYROLL_ACTION_LABELS[primary]}
    </button>
  )
}

/** Phone: the run's secondary actions in one ⋯ sheet. Nothing when there are none. */
export function PayrollRowPhoneMenu(props: PayrollRowActionBarProps & { periodLabel: string }) {
  const { secondary } = phoneActions(props)
  const run = runOf(props)
  const items = secondary
    .filter(a => !(props.isBusy && (a === 'generate' || a === 'regenerate' || a === 'regenerate_today')))
    .map(a => ({ key: a, label: PAYROLL_ACTION_LABELS[a], onSelect: run[a] }))
  return <PhoneHeaderMenu label={`${props.periodLabel} actions`} items={items} />
}

// ─── Attention ────────────────────────────────────────────────────────────────

/**
 * The Attention cell: an icon, or nothing to say.
 *
 * The warning text it replaces was the reason rows had uneven heights — a
 * two-line staleness note beside a one-line neighbour. The sentence has not
 * been dropped, it moved into the popup this opens.
 */
export function PayrollAttentionIndicator({
  detail, onOpen,
}: { detail: PayrollAttentionDetail | null; onOpen: () => void }) {
  if (!detail) {
    return <span style={{ fontSize: 12.5, color: '#686D6C' }}>—</span>
  }

  const Icon = detail.tone === 'amber' ? AlertTriangle : History

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={PAYROLL_ATTENTION_ARIA_LABEL}
      aria-haspopup="dialog"
      // Colour alone never carries the meaning: the tooltip names the state.
      title={detail.title}
      className={`boe-payroll-attention boe-payroll-attention--${detail.tone}`}
    >
      <Icon size={16} strokeWidth={2.2} aria-hidden="true" />
    </button>
  )
}

export type PayrollReopenNote = {
  actorName: string | null
  at: string
  reason: string | null
}

/**
 * The Attention detail, in the module's existing dialog shell.
 *
 * Deliberately short: what happened, which period, when it was last generated,
 * what to do, and the one button that starts doing it. The full lock/unlock
 * history is not an admin's first question on this screen, and printing it here
 * would rebuild the tall cell this popup exists to remove.
 */
export function PayrollAttentionModal({
  detail, periodLabel, lastGeneratedLabel, reopened, onAct, onClose,
}: {
  detail: PayrollAttentionDetail
  periodLabel: string
  lastGeneratedLabel: string
  reopened: PayrollReopenNote | null
  onAct: (action: PayrollPeriodAction) => void
  onClose: () => void
}) {
  return (
    <PayrollModal title={detail.title} onClose={onClose} width={420}>
      <div style={{ fontSize: 13, color: colors.secondary, lineHeight: 1.55 }}>
        {detail.body}
      </div>

      <dl style={{
        display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '5px 14px',
        margin: 0, fontSize: 12,
      }}>
        <dt style={{ color: colors.muted }}>Payroll period</dt>
        <dd style={{ margin: 0, color: colors.primary, fontWeight: 600 }}>{periodLabel}</dd>
        <dt style={{ color: colors.muted }}>Last generated</dt>
        <dd style={{ margin: 0, color: colors.primary }}>{lastGeneratedLabel}</dd>
      </dl>

      {detail.steps.length > 0 && (
        <ol style={{
          margin: 0, paddingLeft: 18, fontSize: 12.5,
          color: colors.secondary, lineHeight: 1.7,
        }}>
          {detail.steps.map(s => <li key={s}>{s}</li>)}
        </ol>
      )}

      {detail.steps.length === 0 && detail.action === 'regenerate' && (
        <div style={{ fontSize: 12.5, color: colors.secondary, lineHeight: 1.55 }}>
          Regenerate this payroll so the results match the corrected attendance.
        </div>
      )}

      {reopened && (
        <div style={{
          fontSize: 12, color: colors.secondary, lineHeight: 1.5,
          background: 'rgba(51,90,134,0.08)', borderRadius: 8, padding: '8px 10px',
        }}>
          <span style={{ fontWeight: 600, color: '#335A86' }}>Reopened after locking</span>
          {' · '}
          {reopened.actorName ?? 'Unknown admin'} · {reopened.at}
          {reopened.reason && (
            <div style={{ color: colors.tertiary, marginTop: 3 }}>“{reopened.reason}”</div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', paddingTop: 2 }}>
        <button
          type="button"
          onClick={onClose}
          className="boe-btn boe-btn-ghost"
          style={{ padding: '8px 18px', fontSize: 13 }}
        >
          Close
        </button>
        {detail.action && (
          <button
            type="button"
            onClick={() => onAct(detail.action!)}
            className="boe-btn boe-btn-primary"
            style={{ padding: '8px 18px', fontSize: 13 }}
          >
            {PAYROLL_ACTION_LABELS[detail.action]}
          </button>
        )}
      </div>
    </PayrollModal>
  )
}

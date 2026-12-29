'use client'

// THE FILES ROW AND THE APPROVALS CARD OF THE ORDER PAGE.
//
// PAGE-OWNED, like OrderWorkspace.tsx and OrderPiSections.tsx beside it.
// EVERY COMPONENT HERE IS A FUNCTION OF ITS PROPS: nothing fetches, writes,
// authorizes or decides. Which PI is in force is orderMainPi's answer; which
// supporting files are current is orderDocumentSubmissions'; who may move a
// Fabric or Finish status is the database's, re-derived under a row lock every
// time. These draw the answers.
//
// The Files row, the Approvals and pending card, the reviewer's decision buttons, and the dialogs they open.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Eye, FileSpreadsheet, Upload, X } from 'lucide-react'
import { productPicturesLine, PRODUCT_PICTURES_TITLE, type ProductPicturesState } from '@/lib/orders/productPictures'
import { colors } from '@/lib/tokens'
import { MultilineText } from '@/components/ui/MultilineText'
import { chosenFileViewOpen } from '@/components/ui/ChosenFilePreview'
import type { PiViewerItem } from '@/lib/pi/previewView'
import {
  MAIN_PI_DOWNLOAD_LABEL,
  MAIN_PI_ORIGINAL_EXCEL_LABEL,
  MAIN_PI_VIEW_LABEL,
  PI_HISTORY_CURRENT_BADGE,
  PI_HISTORY_MODAL_EMPTY,
  PI_HISTORY_MODAL_TITLE,
  REMARK_LABEL,
  type MainPiCard,
  type PiTimelineEntry,
} from '@/lib/orders/orderMainPi'
import {
  REVIEW_PI_CHANGES_LABEL,
  UPLOAD_REVISION_BUTTON_LABEL,
  type PiVersionTone,
  type PiVersionView,
} from '@/lib/orders/orderPiVersions'
import {
  ACCEPT_FOR_PRODUCTION_LABEL,
  CANNOT_ACCEPT_LABEL,
  RECOVER_ALIGNMENT_LABEL,
  type OperationsHandoffView,
  type PersistedOperationsHandoff,
} from '@/lib/orders/operationsHandoff'
import { piPdfChoice, PI_PDF_ACCEPTED_LABEL, PI_PDF_PENDING_LABEL } from '@/lib/orders/piClientDocument'
import { MoreActionsMenu } from './MoreActionsMenu'
import {
  DOCUMENTS_TITLE,
  DOC_CLIENT_PO_TITLE,
  DOC_DESIGN_FILES_TITLE,
  DOCUMENTS_HISTORY_PI_FILES_TITLE,
  DOCUMENTS_HISTORY_TITLE,
  type ClientPoDocument,
} from '@/lib/orders/orderDocumentsPanel'
import OrderPendencies from './OrderPendencies'
import {
  SAMPLE_FIELD_LABEL, SAMPLE_NONE_LABEL, SAMPLE_TYPES, SAMPLE_TYPE_LABEL, SAMPLE_TYPE_OPTION_LABEL, readSampleType, type SampleType,
} from '@/lib/orders/sampleType'
import styles from './orderPage.module.css'
import { FLAG_LINES_LABEL } from '@/lib/orders/lineFlags'
import {
  APPROVAL_STATUS_LABEL,
  EVIDENCE_VIEW_LABEL,
  FABRIC_FINISH_UPDATE_LABEL,
  type ApprovalStanding,
} from '@/lib/orders/orderApprovals'
import {
  CORRECT_AND_RESUBMIT_LABEL,
  type DocumentChangeView,
  type PersistedDocumentFile,
  type SupportingRowView,
} from '@/lib/orders/orderDocumentSubmissions'

// ── Shared chrome ─────────────────────────────────────────────────────────────

export type StatusTone = 'green' | 'amber' | 'red' | 'neutral'

const TONE: Record<StatusTone, { bg: string; fg: string; border: string }> = {
  green:   { bg: colors.greenTint, fg: '#276247', border: 'rgba(39,98,71,0.32)' },
  amber:   { bg: colors.amberTint, fg: '#805B0D', border: 'rgba(196,138,26,0.30)' },
  red:     { bg: colors.redTint,   fg: '#B42332', border: 'rgba(180,35,50,0.32)' },
  neutral: { bg: colors.raised,    fg: colors.secondary, border: colors.border },
}

/**
 * A status, in words first.
 *
 * COLOUR IS NEVER THE MESSAGE. Every pill below carries the word as well as the
 * tint, so nothing on this workspace depends on a reader telling amber from
 * red — the same rule the Order status pill in the command header follows.
 */
export function StatusPill({ label, tone, strong = false }: {
  label: string
  tone: StatusTone
  strong?: boolean
}) {
  const t = TONE[tone]
  return (
    <span
      className={strong ? 'order-status-chip order-status-chip--strong' : 'order-status-chip'}
      style={{ background: t.bg, color: t.fg, borderColor: t.border }}
    >
      {label}
    </span>
  )
}

// ── 1. Files ──────────────────────────────────────────────────────────────────

/** Accepted or proposed files: the name opens it, the icon saves it, the rest are behind "N more". */
function FileLinks({ files, onOpen, onDownload, limit = 1 }: {
  files: readonly PersistedDocumentFile[]
  onOpen: (f: PersistedDocumentFile) => void
  /** Saves the file under its own name. Absent: the name only opens it. */
  onDownload?: (f: PersistedDocumentFile) => void
  limit?: number
}) {
  const link = (f: PersistedDocumentFile) => (
    <li key={f.id}>
      <button type="button" className={`${styles.link} ${styles.fileName}`} onClick={() => onOpen(f)} title={`View ${f.file_name}`}>{f.file_name}</button>
      {onDownload && (
        <button type="button" className={styles.icon} onClick={() => onDownload(f)} aria-label={`Download ${f.file_name}`} title="Download">
          <Download size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      )}
    </li>
  )
  const rest = files.slice(limit)
  return (
    <div className={styles.fileList}>
      <ul>{files.slice(0, limit).map(link)}</ul>
      {rest.length > 0 && <details><summary>{rest.length} more</summary><ul>{rest.map(link)}</ul></details>}
    </div>
  )
}

/**
 * THE FILES, IN ONE ROW (owner-approved mock-up, 29 Dec 2026): the PI in force in the formats people use, its
 * pictures, the Design files and the Client PO. Only ACCEPTED files are drawn in the row; files waiting for a
 * decision, or refused, are a line above it with this reader's one control. Under it, the Sales highlight and the
 * Notes, only when there are any. The PI's versions and changes are the PI changes card's.
 *
 * Opening a file signs it on the press through the reader's own session. Which control is drawn is the page's
 * courtesy: every RPC re-decides it.
 */
export function OrderDocumentsPanel({
  mainPi, clientPo, onDownload, downloading, supporting, changes = [], onReviewChange, onResubmitChange,
  onOpenFile, onDownloadFile, fileError = null, onOpenPdf, pictures, footer, handoffs,
}: {
  mainPi: MainPiCard
  /** Used only when the Order has no supporting-document read (legacy). */
  clientPo?: ClientPoDocument
  /** Saves the version's original workbook. */
  onDownload: (version: PiVersionView) => void
  downloading: boolean
  /** What is on file for each supporting category (accepted submissions only). */
  supporting?: { design: SupportingRowView; clientPo: SupportingRowView }
  /** Design files / Client PO submissions pending or rejected. */
  changes?: readonly DocumentChangeView[]
  onReviewChange?: (s: DocumentChangeView['submission']) => void
  onResubmitChange?: (s: DocumentChangeView['submission']) => void
  onOpenFile?: (f: PersistedDocumentFile) => void
  onDownloadFile?: (f: PersistedDocumentFile) => void
  /** A file that could not be opened, said once under the row. */
  fileError?: string | null
  /** Opens a PI version's PDF, rendered from that version's own details (20270116000000). */
  onOpenPdf?: (versionId: string, download: boolean) => void
  pictures?: ProductPicturesBlockProps
  /** The Sales highlight and the Order's notes. Nothing is drawn when both are empty. */
  footer?: React.ReactNode
  /**
   * The Operations handoffs: while the version in force waits for Operations, PDF offers it and the version they
   * last accepted (owner, 14 Dec 2026). Absent: PDF opens the version in force.
   */
  handoffs?: { live: PersistedOperationsHandoff | null; history: readonly PersistedOperationsHandoff[] }
}) {
  const open = (f: PersistedDocumentFile) => onOpenFile?.(f)
  const pdfChoice = handoffs && mainPi.kind === 'ready'
    ? piPdfChoice({ current: mainPi.version, proposal: mainPi.proposal, handoffs }) : null
  return (
    <section className={`${styles.card} ${styles.files}`} aria-label={DOCUMENTS_TITLE} id="documents">
      {changes.map(c => {
        const refused = c.status === 'rejected_admin' || c.status === 'rejected_operations'
        return (
          <div key={c.submission.id} className={styles.wait} data-refused={refused || undefined} role="group" aria-label={`${c.title}: ${c.statusLabel}`}>
            <div>
              <b>{c.title}</b>
              <span className={styles.pill} data-tone={c.tone}>{c.action && !refused ? 'Waiting for you' : c.statusLabel}</span>
              <small>{[c.submittedLine, c.effect].filter(Boolean).join('. ')}</small>
              {c.rejection && <p><strong>Reason:</strong> {c.rejection}</p>}
              {c.note && <small>Note: “{c.note}”</small>}
              {!refused && c.files.length > 0 && <FileLinks files={c.files} onOpen={open} limit={3} />}
            </div>
            {c.action && (
              <button type="button" className="boe-btn boe-btn-primary"
                onClick={() => (c.action === 'resubmit' ? onResubmitChange : onReviewChange)?.(c.submission)}>
                {c.action === 'resubmit' ? CORRECT_AND_RESUBMIT_LABEL : REVIEW_FILES_LABEL}
              </button>
            )}
          </div>
        )
      })}
      <div className={styles.fileRow}>
        <div className={styles.cell} role="group" aria-label={DL_GROUP_LABEL}>
          <b>{mainPi.kind === 'ready' ? `PI V${mainPi.version.versionNumber}` : 'PI'}</b>
          {mainPi.kind !== 'ready' && <span className={styles.quiet} role={mainPi.kind === 'loading' ? 'status' : undefined}>{mainPi.kind === 'loading' ? mainPi.message : FILE_NONE}</span>}
          {mainPi.kind === 'ready' && !mainPi.version.editedInApp && (
            <button type="button" className="boe-btn boe-btn-secondary" onClick={() => onDownload(mainPi.version)} disabled={!mainPi.hasFile || downloading}
              title={`${MAIN_PI_ORIGINAL_EXCEL_LABEL}: ${mainPi.fileName ?? mainPi.reference}`}>
              <FileSpreadsheet size={16} strokeWidth={1.9} aria-hidden="true" />
              {downloading ? 'Preparing…' : DL_EXCEL_LABEL}
            </button>
          )}
          {mainPi.kind === 'ready' && pictures?.onDownloadErp && (
            <button type="button" className="boe-btn boe-btn-secondary" onClick={pictures.onDownloadErp} disabled={pictures.erpBusy} title="Line-items sheet for the production ERP">
              <Download size={16} strokeWidth={1.9} aria-hidden="true" />
              {pictures.erpBusy ? 'Preparing…' : DL_ERP_LABEL}
            </button>
          )}
          {/* THE PI AS THE CLIENT'S DOCUMENT. While this version waits for Operations, the choice of it or the version
              they accepted: said here, never on the PDF (owner, 14 Dec 2026). */}
          {mainPi.kind === 'ready' && onOpenPdf && pdfChoice && (
            <MoreActionsMenu<'pending' | 'accepted'>
              label={DL_PDF_LABEL}
              triggerClassName="boe-btn boe-btn-secondary"
              items={[
                { key: 'pending', label: PI_PDF_PENDING_LABEL(pdfChoice.pending.versionNumber) },
                { key: 'accepted', label: PI_PDF_ACCEPTED_LABEL(pdfChoice.accepted.versionNumber) },
              ]}
              onSelect={k => onOpenPdf(pdfChoice[k].id, true)}
            />
          )}
          {mainPi.kind === 'ready' && onOpenPdf && !pdfChoice && (
            <button type="button" className="boe-btn boe-btn-secondary" onClick={() => onOpenPdf(mainPi.version.id, true)} title="Generated from this version's details">
              {DL_PDF_LABEL}
            </button>
          )}
        </div>
        <ProductPicturesBlock {...pictures} />
        <SupportingCell title={DOC_DESIGN_FILES_TITLE} row={supporting?.design} onOpen={open} onDownload={onDownloadFile} />
        <SupportingCell title={DOC_CLIENT_PO_TITLE} row={supporting?.clientPo} legacy={clientPo?.kind === 'ready' ? clientPo.summary : null} onOpen={open} onDownload={onDownloadFile} />
      </div>
      {footer && <div className={styles.fileFoot}>{footer}</div>}
      {fileError && <p className={styles.problem} style={{ padding: '0 18px 12px' }} role="alert">{fileError}</p>}
    </section>
  )
}

const DL_GROUP_LABEL = 'Download'
const DL_EXCEL_LABEL = 'Excel'
const DL_ERP_LABEL = 'ERP'
const DL_PDF_LABEL = 'PDF'
const REVIEW_FILES_LABEL = 'Review files'
const FILE_NONE = 'None yet'

/** What is on file for one supporting category: accepted files only. */
function SupportingCell({ title, row, legacy = null, onOpen, onDownload }: {
  title: string
  row?: SupportingRowView
  legacy?: string | null
  onOpen: (f: PersistedDocumentFile) => void
  onDownload?: (f: PersistedDocumentFile) => void
}) {
  return (
    <section className={styles.cell} aria-label={title}>
      <b>{title}</b>
      {row?.kind === 'files' ? <FileLinks files={row.files} onOpen={onOpen} onDownload={onDownload} />
        : row?.kind === 'loading' ? <span className={styles.quiet} role="status">Loading…</span>
        : row?.kind === 'unavailable' ? <span className={styles.problem}>These files could not be read.</span>
        : <span className={styles.quiet}>{legacy ?? FILE_NONE}</span>}
    </section>
  )
}

export type ProductPicturesBlockProps = {
  state: ProductPicturesState
  /** Opens the picture viewer grid. */
  onView: () => void
  /** Builds and saves the ZIP of every available picture. */
  onDownloadAll: () => void
  downloading: boolean
  /** Builds and saves the ERP line-items workbook (production team upload). Omitted when there is nothing to export. */
  onDownloadErp?: () => void
  erpBusy?: boolean
  /** The outcome of the last download, said once. */
  message: string | null
}

/** The PI's product pictures. ZIP saves the pictures this reader can actually retrieve; neither button is drawn when there are none. */
function ProductPicturesBlock({ state, onView, onDownloadAll, downloading, message }: Partial<ProductPicturesBlockProps>) {
  const ready = state?.kind === 'ready'
  const warn = state?.kind === 'missing' || state?.kind === 'unreadable'
  return (
    <div className={styles.cell} role="group" aria-label={PRODUCT_PICTURES_TITLE}>
      <b>{ready ? `Pictures (${state.available})` : 'Pictures'}</b>
      {ready ? (
        <>
          <button type="button" className="boe-btn boe-btn-secondary" onClick={onView} aria-haspopup="dialog">
            <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
            View
          </button>
          <button type="button" className="boe-btn boe-btn-secondary" onClick={onDownloadAll} disabled={downloading} title="All product pictures, named by product code">
            <Download size={16} strokeWidth={1.9} aria-hidden="true" />
            {downloading ? 'Preparing ZIP…' : 'ZIP'}
          </button>
        </>
      ) : <span className={warn ? styles.problem : styles.quiet}>{state ? productPicturesLine(state) : FILE_NONE}</span>}
      {/* Some pictures gone from storage: said plainly, beside the buttons that work on the rest. */}
      {ready && state.unavailable > 0 && <small className={styles.problem}>{productPicturesLine(state)}</small>}
      {message && <small role="status">{message}</small>}
    </div>
  )
}

const APPROVAL_TONE = { green: 'green', amber: 'amber', red: 'red', neutral: 'neutral' } as const

export const APPROVALS_TITLE = 'Approvals and pending'

/**
 * WHAT IS APPROVED AND WHAT THE CLIENT STILL OWES (owner-approved mock-up, 29 Dec 2026), beside Payment because it
 * changes often: Fabric and Finish on one line each, the client's list, then the sample choice.
 *
 * A date and a name are drawn only for a status that HAS an event. The permanent trail is behind a disclosure.
 * THE CONTROLS ARE A COURTESY, NOT THE SECURITY: record_order_approval_event() and the pendency RPCs re-derive
 * who may, under a row lock.
 */
export function OrderFabricFinishCard({ standing, canUpdate, updateLabel = FABRIC_FINISH_UPDATE_LABEL, onUpdate, onViewEvidence, busyEvidence, pendencies, sample, note }: {
  standing: ApprovalStanding
  canUpdate: boolean
  /** "Open approvals" where the finishes themselves are approved in the Approvals tab. */
  updateLabel?: string
  /** The Order's "Pending from client" list; omitted = not drawn. */
  pendencies?: { orderId: string; canManage: boolean }
  /** What the approvals and the PI's price disagree about, under the kinds. */
  note?: React.ReactNode
  onUpdate: () => void
  onViewEvidence: (path: string) => void
  /** Which proof is being signed, if any. */
  busyEvidence: string | null
  /** The sample choice (20270320000000), editable when allowed. */
  sample?: { value: SampleType | null; canEdit: boolean; saving: boolean; failure: string | null; onChange: (next: SampleType | null) => void }
}) {
  const [pending, setPending] = useState(0)
  const proof = (path: string) => (
    <button type="button" className={styles.link} onClick={() => onViewEvidence(path)} disabled={busyEvidence === path}>
      {busyEvidence === path ? 'Opening…' : EVIDENCE_VIEW_LABEL}
    </button>
  )
  return (
    <section className={`${styles.card} ${styles.pad}`} id="order-sec-approvals" aria-label={APPROVALS_TITLE}>
      <div className={styles.head}>
        <h2 className={styles.title}>{APPROVALS_TITLE}</h2>
        {pending > 0 && <span className={styles.pill} data-tone="amber">{pending} pending from client</span>}
        {canUpdate && <div className={styles.right}><button type="button" className="boe-btn boe-btn-ghost" onClick={onUpdate}>{updateLabel}</button></div>}
      </div>
      <dl className={styles.kinds}>
        {standing.kinds.map(kind => (
          <div key={kind.kind} className={styles.kind}>
            <dt>{kind.label}</dt>
            <dd><span className={styles.pill} data-tone={APPROVAL_TONE[kind.tone]}>{APPROVAL_STATUS_LABEL[kind.status]}</span></dd>
            <dd className={styles.kindNote}>
              {(kind.approver || kind.at) && <span>{[kind.approver, kind.at].filter(Boolean).join(', ')}</span>}
              {kind.evidencePath && proof(kind.evidencePath)}
              {kind.history.length > 0 && (
                <details>
                  <summary>{kind.history.length} earlier change{kind.history.length === 1 ? '' : 's'}</summary>
                  <ol>
                    {kind.history.map(event => (
                      <li key={event.id}>{event.statusLabel}, {event.actor}, {event.at} {event.evidencePath && proof(event.evidencePath)}</li>
                    ))}
                  </ol>
                </details>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {!canUpdate && <p className={styles.quiet} style={{ marginTop: 8, fontSize: 13 }}>{standing.readOnlyNote}</p>}
      {note}
      {pendencies && <OrderPendencies orderId={pendencies.orderId} canManage={pendencies.canManage} onCount={setPending} />}
      {sample && (
        <div className={styles.sample}>
          <label htmlFor="order-sample">{SAMPLE_FIELD_LABEL}</label>
          {sample.canEdit ? (
            <select id="order-sample" className="pi-form-input" value={sample.value ?? ''} disabled={sample.saving} onChange={e => sample.onChange(readSampleType(e.target.value))}>
              <option value="">{SAMPLE_NONE_LABEL}</option>
              {SAMPLE_TYPES.map(t => <option key={t} value={t}>{SAMPLE_TYPE_OPTION_LABEL[t]}</option>)}
            </select>
          ) : <output id="order-sample">{sample.value ? SAMPLE_TYPE_LABEL[sample.value] : SAMPLE_NONE_LABEL}</output>}
          {sample.failure && <p className={styles.problem} role="alert">{sample.failure}</p>}
        </div>
      )}
    </section>
  )
}

// ── 4. Operations review: the reviewer's decision ─────────────────────────────

/**
 * THE OPERATIONS REVIEWER'S DECISION ON THE PI VERSION IN FORCE
 * (20261229000000), drawn as the two buttons on the right of the attention
 * strip that already names that version as awaiting review or flagged.
 *
 * IT REPLACED THE OPERATIONS REVIEW CARD, which restated the version, the
 * approver, the reviewer and the alignment — facts the strip, the Production
 * row of the summary and the Documents box already carry, and the Order's
 * activity trail keeps on record. Only the decision moved; the rule behind it
 * did not.
 *
 * ONE SET OF CONTROLS, FOR ONE PERSON. They come from view.actions, which
 * draws them only for the assigned operations reviewer, never under View As,
 * and never for an administrator in their place — being an admin is not being
 * operations. decide_order_operations_handoff() re-derives all of that under a
 * row lock, so a call from somebody who never saw the buttons is refused just
 * the same.
 *
 * NOTHING ONCE THE VERSION IS ACCEPTED. The strip stops naming the review, so
 * these go with it; withdrawing an acceptance is a rare move and sits in the
 * header's overflow. THE ONE EXCEPTION (20270116000000): an accepted version
 * whose Order was put on hold because its advance fell below 40% offers
 * "Align production again" — the same decision, against the same acceptance —
 * disabled with its reason until the Order is ready. It is offered to whoever
 * is the operations reviewer NOW (review R1), which readiness.realign says;
 * when no reviewer can act, an administrator is offered the recorded recovery
 * instead. Both doors decide again under lock.
 */
export const ALIGN_AGAIN_LABEL = 'Align production again'

export function OperationsReviewActions({
  view, busy, onAccept, onCannotAccept, onFlagLines, acceptBlockedReason = null, heldForAdvance = false,
  realignOffered = false, recoverOffered = false, onRecover,
}: {
  view: OperationsHandoffView | null
  busy: boolean
  onAccept: () => void
  onCannotAccept: () => void
  /**
   * Line-by-line review (20270616000000). Given only when this database has it and the PI has lines:
   * the Cannot accept button then reads "Flag lines…" and opens the review; the whole-PI reason stays
   * one click away inside it.
   */
  onFlagLines?: () => void
  /**
   * Why accepting cannot align production now (the 40% advance on the amended
   * value, 20270116000000). The button says so instead of failing on press;
   * the database refuses it either way. "Cannot accept" is never blocked.
   */
  acceptBlockedReason?: string | null
  /** The Order carries an open production hold (readiness.hold). */
  heldForAdvance?: boolean
  /** This reader is the current operations reviewer and may align it again (readiness.realign.by_viewer). */
  realignOffered?: boolean
  /** No reviewer can act and this reader is an active administrator (readiness.realign.recover_by_viewer). */
  recoverOffered?: boolean
  onRecover?: () => void
}) {
  if (view && view.kind === 'recorded' && view.status === 'accepted' && heldForAdvance) {
    if (realignOffered) {
      return (
        <button type="button" className="boe-btn boe-btn-primary order-status-action" onClick={onAccept}
          disabled={busy || !!acceptBlockedReason} title={acceptBlockedReason ?? undefined}
          aria-describedby={acceptBlockedReason ? 'order-advance-blocked' : undefined}>
          {ALIGN_AGAIN_LABEL}
        </button>
      )
    }
    if (recoverOffered && onRecover) {
      return (
        <button type="button" className="boe-btn boe-btn-ghost order-status-action" onClick={onRecover}
          disabled={busy || !!acceptBlockedReason} title={acceptBlockedReason ?? undefined}
          aria-describedby={acceptBlockedReason ? 'order-advance-blocked' : undefined}>
          {RECOVER_ALIGNMENT_LABEL}
        </button>
      )
    }
    return null
  }
  if (!view || view.kind !== 'recorded' || view.status === 'accepted') return null
  if (!view.actions.accept && !view.actions.cannotAccept) return null
  return (
    <>
      {view.actions.cannotAccept && (
        <button type="button" className="boe-btn boe-btn-ghost order-status-action" onClick={onFlagLines ?? onCannotAccept} disabled={busy}>
          {onFlagLines ? FLAG_LINES_LABEL : CANNOT_ACCEPT_LABEL}
        </button>
      )}
      {view.actions.accept && (
        <button type="button" className="boe-btn boe-btn-primary order-status-action" onClick={onAccept}
          disabled={busy || !!acceptBlockedReason} title={acceptBlockedReason ?? undefined}
          aria-describedby={acceptBlockedReason ? 'order-advance-blocked' : undefined}>
          {ACCEPT_FOR_PRODUCTION_LABEL}
        </button>
      )}
    </>
  )
}

// ── The PI history modal ──────────────────────────────────────────────────────

const VERSION_TONE: Record<PiVersionTone, StatusTone> = {
  green: 'green', amber: 'amber', red: 'red', neutral: 'neutral',
}

/**
 * A modal that closes the way every modal should.
 *
 * Escape closes it, the backdrop closes it, focus moves into it on open and
 * returns to whatever opened it on close, and Tab is held inside it while it is
 * open. None of that is decoration: a dialog a keyboard cannot leave, or one
 * that drops focus back to the top of a long page, is a dialog that stops
 * people using the keyboard at all.
 */
function Modal({ title, subtitle, footer, onClose, children, wide = false }: {
  title: string
  /** One quiet line under the title: what this is about, or its headline fact. */
  subtitle?: string | null
  /** A pinned strip under the scrolling body (a footnote, an action). */
  footer?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  wide?: boolean
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  useEffect(() => {
    returnTo.current = document.activeElement as HTMLElement | null
    const node = panel.current
    const focusable = node?.querySelector<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    ;(focusable ?? node)?.focus()
    return () => returnTo.current?.focus?.()
  }, [])

  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    // A chosen file is open large: its own viewer handles Escape and Tab.
    if (chosenFileViewOpen()) return
    if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
    if (event.key !== 'Tab') return
    const node = panel.current
    if (!node) return
    const items = [...node.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter(el => el.offsetParent !== null || el === document.activeElement)
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  }, [onClose])

  return (
    <div className="order-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div
        ref={panel}
        className={wide ? 'order-modal order-modal--wide' : 'order-modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="order-modal-head">
          <div className="order-modal-heading">
            <h2 className="order-modal-title">{title}</h2>
            {subtitle && <p className="order-modal-subtitle">{subtitle}</p>}
          </div>
          <button type="button" className="order-modal-close" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="order-modal-body">{children}</div>
        {footer && <div className="order-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export { Modal as OrderModalShell }

// ── The design-file dialog ────────────────────────────────────────────────────

export const DESIGN_FILES_DIALOG_TITLE = 'Design files'
export const DESIGN_FILES_DIALOG_EMPTY = 'No design files are recorded against this Order.'
/** Said in the dialog, so nobody hunts this screen for an upload control. */
export const DESIGN_FILES_DIALOG_NOTE =
  'These files come from the approved PI. They are added and removed there.'

/**
 * EVERY PICTURE THIS ORDER HOLDS, WITHOUT LEAVING THE ORDER.
 *
 * The Documents box states how many there are; this is the list behind that
 * number, and it opens over the page. There is no design-file screen to go to
 * and this does not invent one.
 *
 * THE PICTURES ARE THE PAGE'S OWN, already resolved and already ordered by
 * buildImageViewerItems — the same sequence the product table and the full-size
 * viewer walk, so a picture is the same picture and in the same place wherever
 * it is opened. Clicking one hands it to that viewer.
 *
 * READ-ONLY, AND HONESTLY SO. These pictures BELONG TO THE APPROVED PI, which is
 * where they are added and removed; this Order screen has never had a way to
 * upload one and this does not pretend otherwise. An upload control here would
 * be a button with nothing behind it, and the control that opens this dialog is
 * called "View files" for the same reason.
 *
 * ORDER-LEVEL DESIGN DOCUMENTS ARE NOT BUILT. Giving an Order its own design
 * files — rather than its PI's — needs a table, an RLS pair, a storage policy
 * and an upload permission, none of which exists. Until it does, this lists what
 * the PI holds, and says so.
 *
 * THUMBNAILS LOAD WHEN THIS OPENS, not when the page does — the dialog is
 * mounted only while it is open, so a reader who never asks for the list never
 * fetches a single image.
 */
export function OrderDesignFilesDialog({ items, onOpen, onClose }: {
  items: readonly PiViewerItem[]
  onOpen: (key: string) => void
  onClose: () => void
}) {
  return (
    <Modal title={DESIGN_FILES_DIALOG_TITLE} onClose={onClose} wide>
      {items.length === 0 ? (
        <p className="order-doc-empty">{DESIGN_FILES_DIALOG_EMPTY}</p>
      ) : (
        <ul className="order-file-grid">
          {items.map(item => (
            <li key={item.key} className="order-file-cell">
              <button
                type="button"
                className="order-file-thumb"
                onClick={() => onOpen(item.key)}
                aria-label={item.label}
              >
                {/* Native lazy loading: a long list fetches what is scrolled to
                    rather than everything the moment the dialog opens.
                    eslint-disable-next-line @next/next/no-img-element */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.url} alt="" loading="lazy" decoding="async" />
              </button>
              <p className="order-file-role">{item.roleLabel}</p>
              <p className="order-file-meta">{item.sequence} · {item.name}</p>
            </li>
          ))}
        </ul>
      )}
      {/* WHERE THESE CAME FROM, AND WHERE THEY ARE CHANGED. Without it a reader
          who finds no upload here concludes the control is missing, rather than
          that it lives on the PI. */}
      {items.length > 0 && <p className="order-doc-note">{DESIGN_FILES_DIALOG_NOTE}</p>}
    </Modal>
  )
}

// ── The approval-evidence dialog ──────────────────────────────────────────────

export const EVIDENCE_DIALOG_TITLE = 'Approval evidence'
export const EVIDENCE_DIALOG_PENDING = 'Opening…'

/**
 * ONE ERP SCREENSHOT, OVER THIS PAGE.
 *
 * It used to be window.open() onto a signed URL — a new tab, no title, no way
 * back, and the Order lost behind it. The URL is still signed on the press
 * through the reader's own session, so the evidence bucket's own policy decides
 * at that moment exactly as before; only where the picture is shown changed.
 *
 * NOTHING IS SIGNED UNTIL SOMEBODY ASKS. The dialog is mounted when a proof is
 * named and unmounted when it closes, so no proof on the page is signed at load.
 */
export function OrderEvidenceDialog({ url, failure, onClose }: {
  /** The signed URL, or null while it is being minted. */
  url: string | null
  failure: string | null
  onClose: () => void
}) {
  return (
    <Modal title={EVIDENCE_DIALOG_TITLE} onClose={onClose} wide>
      {failure ? (
        <p className="order-doc-unavailable" role="alert">{failure}</p>
      ) : url ? (
        <div className="order-evidence-frame">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={EVIDENCE_DIALOG_TITLE} />
        </div>
      ) : (
        <p className="order-doc-loading" role="status">{EVIDENCE_DIALOG_PENDING}</p>
      )}
    </Modal>
  )
}

/**
 * EVERY PI VERSION THIS ORDER HAS CARRIED, newest first, without leaving the
 * page.
 *
 * THE CURRENT ONE IS MARKED, NOT SHOUTED. One quiet badge and a left rule: a
 * history in which one row is three times the size of the others stops being a
 * history and becomes an advertisement for the row somebody already knows.
 *
 * THE FILES ARE NOT SIGNED UNTIL SOMEBODY ASKS. A modal that signed every
 * archived version on open would spend a request per row for files nobody
 * opened, and would mint URLs for documents the reader never named.
 */
export function PiHistoryModal({
  entries, onClose, onView, onDownload, busyId,
  canPropose, onPropose, canDecide, onApprove, error, supporting,
}: {
  entries: readonly PiTimelineEntry[]
  onClose: () => void
  onView: (version: PiVersionView) => void
  onDownload: (version: PiVersionView) => void
  /** Which version's file is being signed, if any. */
  busyId: string | null
  canPropose: boolean
  onPropose: () => void
  canDecide: boolean
  onApprove: (version: PiVersionView) => void
  onReject: (version: PiVersionView) => void
  error: string | null
  /**
   * THE DESIGN FILES AND CLIENT PO SUBMISSIONS, when the page has them: one
   * History link on the Documents card opens both trails, PI versions first.
   */
  supporting?: React.ReactNode
}) {
  return (
    <Modal title={supporting ? DOCUMENTS_HISTORY_TITLE : PI_HISTORY_MODAL_TITLE} onClose={onClose} wide>
      {supporting && <h3 className="order-history-section-title">{DOCUMENTS_HISTORY_PI_FILES_TITLE}</h3>}
      {canPropose && (
        <div className="order-history-toolbar">
          <button type="button" className="boe-btn boe-btn-ghost order-status-action" onClick={onPropose}>
            <Upload size={13} strokeWidth={2} aria-hidden="true" />
            {UPLOAD_REVISION_BUTTON_LABEL}
          </button>
        </div>
      )}

      {error && <p className="order-history-error" role="alert">{error}</p>}

      {entries.length === 0 ? (
        <p className="order-status-empty">{PI_HISTORY_MODAL_EMPTY}</p>
      ) : (
        <ol className="order-history-list">
          {entries.map(entry => {
            const v = entry.version
            return (
              <li
                key={v.id}
                className={entry.isCurrent ? 'order-history-row order-history-row--current' : 'order-history-row'}
              >
                <div className="order-history-row-head">
                  <span className="order-history-version">{v.label}</span>
                  <StatusPill label={v.statusLabel} tone={VERSION_TONE[v.tone]} />
                  {entry.isCurrent && <span className="order-history-current">{PI_HISTORY_CURRENT_BADGE}</span>}
                </div>

                <div className="order-history-meta">
                  Uploaded by {v.uploadedBy} · {v.uploadedAt}
                  {v.decisionLine ? ` · ${v.decisionLine}` : ''}
                </div>
                {/* THE OPERATIONS DECISION (20270113000000): who accepted — or
                    rejected — this version for production, when, and why. */}
                {v.operationsLine && (
                  <div className="order-history-meta">
                    {v.operationsLine}{v.operationsReason ? ` — “${v.operationsReason}”` : ''}
                  </div>
                )}
                {v.status === 'admin_approved' && (
                  <div className="order-history-meta">
                    Awaiting operations acceptance{v.operationsReviewer ? ` by ${v.operationsReviewer}` : ' — no reviewer assigned'}. Not in force yet.
                  </div>
                )}

                <div className="order-history-remark">
                  <span className="order-history-remark-label">{REMARK_LABEL}: </span>
                  <MultilineText
                    className={entry.remarkMissing ? 'order-history-remark-missing' : 'order-history-remark-text'}
                    style={{ margin: 0, display: 'inline' }}
                  >
                    {entry.remark}
                  </MultilineText>
                </div>

                {v.decisionReason && (
                  <div className="order-history-refused">
                    <span className="order-history-remark-label">Refused: </span>
                    <MultilineText style={{ margin: 0, display: 'inline' }}>{v.decisionReason}</MultilineText>
                  </div>
                )}

                <div className="order-history-actions">
                  {canDecide && v.status === 'pending' && (
                    <>
                      <button type="button" className="boe-btn boe-btn-primary order-status-action"
                        onClick={() => onApprove(v)}>
                        {REVIEW_PI_CHANGES_LABEL}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="boe-btn boe-btn-ghost order-status-action"
                    onClick={() => onView(v)}
                    disabled={!v.workbookPath || busyId === v.id}
                    title={v.workbookName ?? v.label}
                  >
                    <FileSpreadsheet size={13} strokeWidth={2} aria-hidden="true" />
                    {busyId === v.id ? 'Opening…' : MAIN_PI_VIEW_LABEL}
                  </button>
                  <button
                    type="button"
                    className="boe-btn boe-btn-ghost order-status-action"
                    onClick={() => onDownload(v)}
                    disabled={!v.workbookPath || busyId === v.id}
                    title={v.workbookName ?? v.label}
                  >
                    <Download size={13} strokeWidth={2} aria-hidden="true" />
                    {MAIN_PI_DOWNLOAD_LABEL}
                  </button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {supporting && (
        <>
          <h3 className="order-history-section-title">Design Files and Client PO</h3>
          {supporting}
        </>
      )}
    </Modal>
  )
}

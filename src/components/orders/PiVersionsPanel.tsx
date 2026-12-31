'use client'

// ── PI HISTORY: V1 → V2 → V3, AND EDIT PI (20270115000000) ───────────────────
//
// A popup opened from the Main PI row of the Documents card, listing one entry
// per version, oldest first. Each says what the version is (current, awaiting a
// decision, rejected, replaced), when, by whom, and what it changed. A pending
// or rejected version stays in the history and never replaces the current one.
// It used to be a standalone strip under Documents; it is the same data, the
// same View / Review changes doors and the same Edit PI editor, now on demand.
//
// PI HISTORY IS NOT DOCUMENT HISTORY. The Documents header's "Document history"
// is the file trail — every uploaded workbook and every Design Files / Client PO
// submission. This is the PI's versions and their decisions.
//
// The Admin opens a proposed version to see it against the one in force —
// changed fields with old and new values, products added, removed and changed
// with their quantity, price and total deltas, photo changes — and authorizes
// or rejects it there. Approving puts it in force and amends the Order to its
// values (20270116000000); Operations is then sent it for review. Every version
// opens its own PDF, rendered from its own content.

import { MERGED_LABEL, mergedIntoVersion } from '@/lib/orders/orderPiVersions'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { colors } from '@/lib/tokens'
import { OrderModalShell } from '@/app/orders/[id]/OrderStatusWorkspace'
import { ownMoney, piInRupees, toRupees } from '@/lib/pi/usdMoney'
import { notifyPiSubmission } from '@/lib/notify'
import {
  diffPi,
  normalizePi,
  normalizeProposal,
  parseAmount,
  PI_PRICES_CHANGED_EVENT,
  priceChangeLines,
  pricesSetAtApproval,
  contentUsdRate,
  repriceProposal,
  type NormalizedPi,
  type PiContentImage,
  type PiContentItem,
  type StoredProposal,
} from '@/lib/orders/piEdit'
import { parseClientFabric } from '@/lib/orders/clientFabric'
import { loadOrderProductCodes } from '@/lib/orders/orderProductCodes'
import { loadPiContentAsViewer } from './PiEditor'
import { badPrice, PiFullReview } from './PiFullReview'
import { PiLineReview, requestPiRevisionApproval, type PiLineReviewData } from './PiLineReview'
import { percentText, rupees, type AdvanceReadiness } from '@/lib/orders/advanceReadiness'
import {
  PI_EDITED_VERSION_WORKBOOK_NOTE,
  PI_VERSION_PDF_DOWNLOAD_LABEL,
  PI_VERSION_PDF_VIEW_LABEL,
  piVersionPdfHref,
} from '@/lib/orders/piVersionPdf'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { PI_VERSIONS_HISTORY_LABEL } from '@/lib/orders/orderDocumentsPanel'
import { ORDER_PI_WORKBOOK_URL_TTL_SECONDS } from '@/lib/orders/orderPiHandoff'
import {
  operationsOutcomeByVersion, splitOperationsHandoffs, unansweredVersionWarning, type PersistedOperationsHandoff,
} from '@/lib/orders/operationsHandoff'
import { approvalAdvanceNote, type WorkbookLineReview } from '@/lib/orders/workbookRevisionPreview'

/** What an Admin reads above a revised workbook's comparison. */
export const WORKBOOK_PREVIEW_NOTE =
  'Read from the revised workbook on this device. The server reads the workbook again when you approve, and that is what is applied.'
export const WORKBOOK_PREVIEW_LOADING = 'Reading the revised workbook…'
export const WORKBOOK_PREVIEW_FAILED =
  'The revised workbook could not be read here, so its changes cannot be shown. Open it from Document history before deciding.'

export type PiVersionRow = {
  id: string
  version_number: number
  status: 'pending' | 'admin_approved' | 'approved' | 'rejected' | 'superseded'
  source_kind: 'workbook' | 'edit'
  uploaded_by: string | null
  uploaded_at: string
  decided_by: string | null
  decided_at: string | null
  revision_reason: string | null
  decision_reason: string | null
  operations_reason: string | null
  proposal: Partial<StoredProposal> | null
  /** A revised workbook's file, read for the Admin's preview before approval. */
  workbook_path?: string | null
}

export const VERSION_STATUS_LABEL: Record<PiVersionRow['status'], string> = {
  approved: 'Current',
  pending: 'Awaiting Admin approval',
  admin_approved: 'Awaiting Operations acceptance',
  rejected: 'Rejected',
  superseded: 'Replaced',
}

/** The version's state in words: a revision Sales added to reads "Merged into V6", never "Rejected". */
export const versionStatusLabel = (v: Pick<PiVersionRow, 'status' | 'decision_reason'>): string => {
  const into = mergedIntoVersion(v)
  return into !== null ? MERGED_LABEL(into) : VERSION_STATUS_LABEL[v.status]
}

/** What a version changed, as separate short lines (each is a chip on its card). Empty for the original PI. */
export function versionChanges(v: PiVersionRow): string[] {
  if (v.version_number === 1) return []
  const lines = v.proposal?.change_summary
  if (Array.isArray(lines) && lines.length > 0) return lines.filter(l => typeof l === 'string' && l.trim() !== '')
  return [v.source_kind === 'workbook' ? 'New workbook uploaded' : 'Edited in the app']
}

/** The one-line account of what a version is, for its card. */
export function versionSummary(v: PiVersionRow): string {
  if (v.version_number === 1) return 'Original PI'
  return versionChanges(v).join(' · ')
}

export type PiChangeChip = { text: string; direction: 'up' | 'down' | 'none' }

/** A grand-total line that says it went up or down is coloured as such; every other line is neutral. */
export function changeChip(text: string): PiChangeChip {
  if (/^Grand total\s*\+/i.test(text)) return { text, direction: 'up' }
  if (/^Grand total\s*[−-]/i.test(text)) return { text, direction: 'down' }
  return { text, direction: 'none' }
}

type PriceEvent = { payload: unknown; created_at: string }

export type PiHistoryCard = {
  id: string
  versionNumber: number
  version: PiVersionRow
  status: PiVersionRow['status']
  statusLabel: string
  /** Its changes went on in a later version; it was not refused. */
  merged: boolean
  isCurrent: boolean
  chips: PiChangeChip[]
  /** Why the version was made; only for V2 onwards. */
  reason: string | null
  /** Why it was refused, when it was. */
  rejection: string | null
  /** The 'edited in the app, no workbook of its own' note, for the version in force. */
  editedNote: string | null
  uploaded: { by: string | null; when: string }
  decided: { by: string | null; when: string } | null
  /** What the version is waiting for, when it is undecided. */
  waiting: string | null
  /** What Operations said about it, once it was passed on (20271039000000). */
  operations: string | null
}

/**
 * THE POPUP'S CARDS, NEWEST FIRST (owner, 2026-10-26: it was oldest first). The
 * version in force leads, then what has been tried since and what it replaced.
 * Nothing is re-derived: every field is the row's own, worded here once.
 */
export function piHistoryCards(versions: readonly PiVersionRow[], names: Record<string, string>,
  handoffs: readonly PersistedOperationsHandoff[] = [], priceEvents: readonly PriceEvent[] = []): PiHistoryCard[] {
  const nameOf = (id: string | null) => (id && names[id] ? names[id] : null)
  const operations = operationsOutcomeByVersion({
    handoffs, formatWhen: whenTime,
    versionNumberOf: id => versions.find(v => v.id === id)?.version_number ?? null,
  })
  return [...versions]
    .sort((a, b) => b.version_number - a.version_number)
    .map(v => {
      const decided = !!v.decided_at && v.status !== 'pending'
      const priced = pricesSetAtApproval(v, priceEvents)
      return {
        id: v.id,
        versionNumber: v.version_number,
        version: v,
        status: v.status,
        statusLabel: versionStatusLabel(v),
        merged: mergedIntoVersion(v) !== null,
        isCurrent: v.status === 'approved',
        chips: (priced ? [...priced.change_summary, ...priceChangeLines(priced.price_changes, priced.usd_rate).map(l => `Price set at approval: ${l}`)] : versionChanges(v)).map(changeChip),
        reason: v.version_number > 1 && v.revision_reason ? v.revision_reason : null,
        rejection: v.status === 'rejected' && mergedIntoVersion(v) === null ? (v.operations_reason ?? v.decision_reason ?? null) : null,
        editedNote: v.source_kind === 'edit' && v.status === 'approved' ? PI_EDITED_VERSION_WORKBOOK_NOTE(v.version_number) : null,
        uploaded: { by: nameOf(v.uploaded_by), when: when(v.uploaded_at) },
        decided: decided ? { by: nameOf(v.decided_by), when: when(v.decided_at) } : null,
        waiting: v.status === 'pending' ? 'Waiting for an Admin to decide'
          : v.status === 'admin_approved' ? 'Waiting for Operations to accept' : null,
        operations: operations[v.id] ?? null,
      }
    })
}

/** The popup's one headline: how many versions, and which is in force. */
export function piHistorySubtitle(versions: readonly PiVersionRow[]): string {
  const current = versions.find(v => v.status === 'approved')
  const count = `${versions.length} version${versions.length === 1 ? '' : 's'}`
  return current ? `${count} · V${current.version_number} is in force` : count
}

const BADGE_CLASS: Record<PiVersionRow['status'], string> = {
  approved: 'boe-badge-completed',
  pending: 'boe-badge-waiting',
  admin_approved: 'boe-badge-waiting',
  rejected: 'boe-badge-blocked',
  superseded: 'boe-badge-pending',
}

/**
 * THE VERSIONS AS A TIMELINE OF CARDS. Priority order inside a card: which
 * version and whether it is in force; what it changed (chips); why (quote); who
 * uploaded and decided it, and when; then the one door, View. A refusal is red.
 */
export function PiHistoryTimeline({ cards, isAdmin, onView }: {
  cards: readonly PiHistoryCard[]
  isAdmin: boolean
  onView: (version: PiVersionRow) => void
}) {
  return (
    <ol className="pih-list">
      {cards.map(c => (
        <li key={c.id} aria-label={`PI V${c.versionNumber}`} className={c.isCurrent ? 'pih-card pih-card--current' : 'pih-card'}>
          <div className="pih-head">
            <span className="pih-no">V{c.versionNumber}</span>
            <span className={`pih-badge ${BADGE_CLASS[c.merged ? 'superseded' : c.status]}`}>{c.statusLabel}</span>
            <button type="button" className="boe-btn boe-btn-secondary pih-view" onClick={() => onView(c.version)}>
              {isAdmin && c.status === 'pending' ? 'Review changes' : `View V${c.versionNumber}`}
            </button>
          </div>
          {c.waiting && <p className="pih-waiting">{c.waiting}</p>}
          {c.chips.length > 0 && (
            <ul className="pih-chips" aria-label="What changed">
              {c.chips.map(ch => (
                <li key={ch.text} className={ch.direction === 'none' ? 'pih-chip' : `pih-chip pih-chip--${ch.direction}`}>{ch.text}</li>
              ))}
            </ul>
          )}
          {c.reason && (
            <>
              <p className="pih-label">Reason</p>
              <blockquote className="pih-quote">{c.reason}</blockquote>
            </>
          )}
          {c.rejection && <p className="pih-refused"><strong>Rejected:</strong> {c.rejection}</p>}
          <dl className="pih-meta">
            <div>
              <dt>Uploaded by</dt>
              <dd>{c.uploaded.by ? `${c.uploaded.by} · ` : ''}{c.uploaded.when}</dd>
            </div>
            <div>
              <dt>{c.merged ? 'Merged by' : c.decided ? 'Decided by' : 'Decision'}</dt>
              <dd>{c.decided ? `${c.decided.by ? `${c.decided.by} · ` : ''}${c.decided.when}` : 'Not decided yet'}</dd>
            </div>
            {c.operations && (
              <div style={{ gridColumn: '1 / -1' }}>
                <dt>Operations</dt>
                <dd>{c.operations}</dd>
              </div>
            )}
          </dl>
          {c.editedNote && <p className="pih-note">{c.editedNote}</p>}
        </li>
      ))}
    </ol>
  )
}

/** Whatever a version detail returned, in the comparison's one shape. */
export function normalizeVersionContent(detail: { source: string; content: Record<string, unknown> | null; client_fabric?: unknown } | null): NormalizedPi | null {
  if (!detail || !detail.content) return null
  const c = detail.content
  if (detail.source === 'proposal') return normalizeProposal(c as { payload: Record<string, unknown>; terms?: Record<string, unknown> })
  if (detail.source === 'staged') return normalizeProposal(c as { payload: Record<string, unknown> })
  if (detail.source === 'captured') {
    return normalizePi({ submission: (c.submission ?? {}) as Record<string, unknown>,
      items: (c.items ?? []) as PiContentItem[], images: (c.images ?? []) as PiContentImage[], clientFabric: parseClientFabric(detail.client_fabric) })
  }
  if (detail.source === 'snapshot') {
    const order = (c.order ?? {}) as Record<string, unknown>
    return normalizePi({ submission: { client_name: order.client_name, grand_total: order.total_value,
      gross_product_amount: order.total_product_value, billing_percentage: order.billing_percentage },
      items: (c.items ?? []) as PiContentItem[], images: (c.images ?? []) as PiContentImage[] })
  }
  return null
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '')
// With the time: two versions of one PI can follow each other within hours.
const whenTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '')

export const PI_HISTORY_INTRO = 'Every version of this Order’s PI, newest first. Open one to see its products, figures and PDF.'
export const PI_HISTORY_EMPTY = 'No PI versions are recorded for this Order yet.'
export const PI_HISTORY_READ_FAILED = 'The PI versions could not be read just now. Close this and try again.'
export const EDIT_PI_BLOCKED_NOTE =
  'A revised PI is waiting for a decision; Edit PI is available again once it is decided.'

/** Sales adds to a revision that still waits, instead of waiting for its decision (20271088000000). */
export const ADD_CHANGES_LABEL = (version: number) => `Add changes to V${version}`

/** A version that still waits for a decision blocks a second proposal. */
export const isOpenRevision = (status: string) => status === 'pending' || status === 'admin_approved'

/**
 * THE PI HISTORY POPUP AND THE EDIT PI EDITOR, both opened by the page.
 *
 * The page draws the two triggers (in the Documents card's Main PI row) and
 * owns whether each is open; this component owns what they show. The versions
 * are read when the popup opens and again whenever the page's own version read
 * changes (refreshKey), so it never shows a stale state.
 *
 * Opening one version DRILLS IN: the list closes while that version's dialog is
 * open and comes back when it closes, so two dialogs never compete for Escape.
 */
export function PiVersionHistory({
  supabase, orderId, orderNumber, submissionId, isAdmin,
  open, onClose, notice, onNotice, onChanged, refreshKey, handoffs = [],
}: {
  supabase: SupabaseClient
  orderId: string
  orderNumber: string
  submissionId: string
  /** Retained so existing callers type-check: Edit PI now lives on the Main PI row. */
  mayEdit?: boolean
  /** An active admin, not under View As: may authorize or reject a pending version. */
  isAdmin: boolean
  /** Retained for callers; the Main PI row shows the blocked state. */
  hasOpenRevision?: boolean
  open: boolean
  onClose: () => void
  editing?: boolean
  onEdit?: () => void
  onEditClose?: () => void
  /** The last outcome (a proposal sent, a version decided), said in the popup too. */
  notice: string | null
  onNotice: (message: string) => void
  onChanged: () => void
  /** Changes whenever the page re-reads the versions (e.g. after Operations
   *  accepts one in #205's dialog). */
  refreshKey?: string
  /** The Order's operations handoffs, as the page already reads them: what Operations said per version. */
  handoffs?: readonly PersistedOperationsHandoff[]
}) {
  const [versions, setVersions] = useState<PiVersionRow[] | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [priceEvents, setPriceEvents] = useState<PriceEvent[]>([])
  const [readError, setReadError] = useState(false)
  const [viewing, setViewing] = useState<PiVersionRow | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    // Read only while somebody is looking: a closed popup costs no request.
    if (!open) return
    let live = true
    void (async () => {
      setReadError(false)
      const [{ data, error }, priceLog] = await Promise.all([
        supabase.from('order_pi_versions')
          .select('id, version_number, status, source_kind, uploaded_by, uploaded_at, decided_by, decided_at, revision_reason, decision_reason, operations_reason, proposal, workbook_path')
          .eq('order_id', orderId).order('version_number', { ascending: true }),
        supabase.from('order_activity_log').select('payload, created_at').eq('order_id', orderId).eq('event_type', PI_PRICES_CHANGED_EVENT),
      ])
      if (!live) return
      setPriceEvents((priceLog.data ?? []) as PriceEvent[])
      if (error) { setReadError(true); return }
      const rows = (data ?? []) as unknown as PiVersionRow[]
      setVersions(rows)
      const ids = [...new Set(rows.flatMap(r => [r.uploaded_by, r.decided_by]).filter((x): x is string => !!x))]
      if (ids.length > 0) {
        const { data: people } = await supabase.from('users').select('id, full_name').in('id', ids)
        if (live && people) setNames(Object.fromEntries((people as { id: string; full_name: string }[]).map(p => [p.id, p.full_name])))
      }
    })()
    return () => { live = false }
  }, [supabase, orderId, open, reloadKey, refreshKey])

  const refresh = useCallback(() => { setReloadKey(k => k + 1); onChanged() }, [onChanged])

  return (
    <>
      {open && !viewing && (
        <OrderModalShell
          title={PI_VERSIONS_HISTORY_LABEL}
          subtitle={versions && versions.length > 0 ? piHistorySubtitle(versions) : null}
          footer={PI_HISTORY_INTRO}
          wide
          onClose={onClose}
        >
          {/* Edit PI is on the Main PI row now; this is the record of versions. */}
          {notice && <p role="status" className="pi-history-notice">{notice}</p>}

          {readError ? (
            <p className="order-doc-unavailable" role="alert">{PI_HISTORY_READ_FAILED}</p>
          ) : versions === null ? (
            <p className="order-doc-loading" role="status">Loading versions…</p>
          ) : versions.length === 0 ? (
            <p className="order-status-empty">{PI_HISTORY_EMPTY}</p>
          ) : (
            <PiHistoryTimeline cards={piHistoryCards(versions, names, handoffs, priceEvents)} isAdmin={isAdmin} onView={setViewing} />
          )}
        </OrderModalShell>
      )}

      {viewing && (
        <PiVersionDialog supabase={supabase} version={viewing} orderId={orderId} orderNumber={orderNumber} submissionId={submissionId}
          currentVersion={versions?.find(v => v.status === 'approved')?.version_number ?? null} isAdmin={isAdmin}
          liveHandoff={splitOperationsHandoffs(handoffs).live}
          onClose={() => setViewing(null)}
          onDecided={message => { setViewing(null); onNotice(message); refresh() }} />
      )}

    </>
  )
}

/** The matching step opens at the end of the PI, so it is brought into view. Stable, so it runs once. */
const scrollToIt = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

/** The review door: opens one version's dialog from its id, without the history list. */
export function PiRevisionReview({ supabase, versionId, orderId, orderNumber, submissionId, currentVersion, isAdmin, liveHandoff, onClose, onDecided }: {
  supabase: SupabaseClient
  versionId: string
  orderId: string
  orderNumber: string
  submissionId: string
  /** The version in force, which a waiting one is compared with. */
  currentVersion: number | null
  isAdmin: boolean
  liveHandoff?: PersistedOperationsHandoff | null
  onClose: () => void
  onDecided: (message: string) => void
}) {
  const [row, setRow] = useState<PiVersionRow | null>(null)
  useEffect(() => {
    let live = true
    void supabase.from('order_pi_versions')
      .select('id, version_number, status, source_kind, uploaded_by, uploaded_at, decided_by, decided_at, revision_reason, decision_reason, operations_reason, proposal, workbook_path')
      .eq('id', versionId).maybeSingle().then(({ data }) => { if (live && data) setRow(data as unknown as PiVersionRow) })
    return () => { live = false }
  }, [supabase, versionId])
  if (!row) return null
  return <PiVersionDialog supabase={supabase} version={row} orderId={orderId} orderNumber={orderNumber} submissionId={submissionId} currentVersion={currentVersion} isAdmin={isAdmin} liveHandoff={liveHandoff} onClose={onClose} onDecided={onDecided} />
}

/** One version: its products and figures, and — while proposed — how it differs from the one in force. */
function PiVersionDialog({ supabase, version, orderId, orderNumber, submissionId, currentVersion, isAdmin, liveHandoff, onClose, onDecided }: {
  supabase: SupabaseClient
  version: PiVersionRow
  orderId: string
  orderNumber: string
  submissionId: string
  /** The version in force, which a waiting one is compared with. */
  currentVersion: number | null
  isAdmin: boolean
  /** The handoff of the version in force: a warning when Operations has not accepted it. */
  liveHandoff?: PersistedOperationsHandoff | null
  onClose: () => void
  onDecided: (message: string) => void
}) {
  const [content, setContent] = useState<NormalizedPi | null>(null)
  const [current, setCurrent] = useState<NormalizedPi | null>(null)
  const [codes, setCodes] = useState<ReadonlyMap<string, string> | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [review, setReview] = useState<PiLineReviewData | null>(null)
  // A pending revised WORKBOOK, read on this device so the Admin sees what they approve.
  const [workbookPreview, setWorkbookPreview] = useState<'loading' | 'ready' | 'failed' | null>(null)
  const [linesToMatch, setLinesToMatch] = useState<WorkbookLineReview[]>([])
  const [verified, setVerified] = useState<number | null>(null)
  // THE APPROVER'S OWN PRICES, typed over what Sales sent; null = not editing.
  const [typedPrices, setTypedPrices] = useState<Record<string, string> | null>(null)
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    let live = true
    void (async () => {
      const [live$, orderCodes] = await Promise.all([loadPiContentAsViewer(supabase, submissionId), loadOrderProductCodes(supabase, orderId, orderNumber)])
      const cur = live$ ? normalizePi(live$) : null
      if (!live) return
      setCurrent(cur); setCodes(orderCodes)
      if (version.status === 'approved') { setContent(cur); return }
      const { data, error } = await supabase.rpc('order_pi_version_detail', { p_version_id: version.id })
      if (!live) return
      const n = error ? null : normalizeVersionContent(data as { source: string; content: Record<string, unknown> | null })
      if (n) { setContent(n); return }

      // A REVISED WORKBOOK has no recorded contents until it is approved. Read
      // it here, with the parser the upload uses, and map it as the approval does.
      if (version.source_kind === 'workbook' && version.status === 'pending' && version.workbook_path && live$) {
        setWorkbookPreview('loading')
        try {
          const { data: signed, error: urlError } = await supabase.storage.from(ORDER_FILES_BUCKET)
            .createSignedUrl(version.workbook_path, ORDER_PI_WORKBOOK_URL_TTL_SECONDS)
          if (urlError || !signed?.signedUrl) throw new Error('no url')
          const res = await fetch(signed.signedUrl)
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const bytes = new Uint8Array(await res.arrayBuffer())
          const [{ parseBoePiWorkbook }, { previewWorkbookRevision }] = await Promise.all([
            import('@/lib/pi/masterSheetParser'), import('@/lib/orders/workbookRevisionPreview'),
          ])
          const parsed = await parseBoePiWorkbook(bytes, { exportSheet: true })
          if (!parsed.ok) throw new Error('unreadable')
          // An export workbook is valued at the PI's own rate, as its approval does.
          const rate = contentUsdRate(live$)
          if (parsed.data.currency === 'USD' && !rate) throw new Error('no rate')
          const preview = await previewWorkbookRevision(parsed.data.currency === 'USD' ? piInRupees(parsed.data, rate as number) : parsed.data, live$,
            undefined, parsed.data.currency === 'USD' ? rate : null)
          if (!live) return
          setContent(preview.pi); setLinesToMatch(preview.needsReview); setWorkbookPreview('ready')
          return
        } catch {
          if (!live) return
          setWorkbookPreview('failed')
        }
      }
      setUnavailable(true)
    })()
    return () => { live = false }
  }, [supabase, orderId, orderNumber, submissionId, version])

  // THE VERIFIED ADVANCE, so the Admin reads what approval does to the 40% position.
  useEffect(() => {
    if (version.status !== 'pending') return
    let live = true
    void (async () => {
      const { data, error } = await supabase.rpc('order_advance_readiness', { p_order_id: orderId })
      if (!live || error || !data) return
      const v = Number((data as AdvanceReadiness).verified)
      if (Number.isFinite(v)) setVerified(v)
    })()
    return () => { live = false }
  }, [supabase, orderId, version.status])

  const open = version.status === 'pending' || version.status === 'admin_approved'
  // Only an edit revision holds its whole PI in the app; a workbook's prices are in its file.
  const priceable = isAdmin && version.status === 'pending' && version.source_kind === 'edit' && !!version.proposal?.payload
  const pricesBad = Object.values(typedPrices ?? {}).some(badPrice)
  const repriced = useMemo(() => {
    if (!priceable || !typedPrices) return null
    const rates = Object.fromEntries(Object.entries(typedPrices).filter(([, v]) => !badPrice(v)).map(([id, v]) => [id, parseAmount(v) as number]))
    const { proposal, changes } = repriceProposal(version.proposal as StoredProposal, rates)
    return changes.length > 0 ? { pi: normalizeProposal(proposal), rates: Object.fromEntries(changes.map(c => [c.item_id, c.to])) } : null
  }, [priceable, typedPrices, version.proposal])
  const shown = repriced?.pi ?? content
  const diff = useMemo(() => (open && shown && current ? diffPi(current, shown) : null), [open, shown, current])

  // Sign every photo of both versions so the review shows the real product.
  useEffect(() => {
    if (!open) return
    const paths = [...new Set([...(current?.lines ?? []), ...(content?.lines ?? [])].flatMap(l => (l.photo ? [l.photo] : [])))]
    if (paths.length === 0) return
    let live = true
    void supabase.storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 600).then(({ data }) => {
      if (!live || !data) return
      setPhotoUrls(Object.fromEntries(data.filter(x => x.signedUrl && x.path).map(x => [x.path as string, x.signedUrl as string])))
    })
    return () => { live = false }
  }, [supabase, open, current, content])

  const approve = async (lineMap?: Record<string, string>) => {
    setBusy(true); setFailure(null)
    try {
      const { ok, body, review: needsReview } = await requestPiRevisionApproval(version.id, lineMap, repriced?.rates)
      // A revised WORKBOOK whose lines cannot all be matched by item number:
      // the admin matches them here, and approves again (20270116000000).
      if (needsReview) { setReview(needsReview); return }
      if (!ok) { setFailure(typeof body.message === 'string' ? body.message : 'This revision could not be approved just now.'); return }
      setReview(null)
      void notifyPiSubmission({ event: 'pi_revision_approved', submissionId })
      const adv = body.advance as AdvanceReadiness | undefined
      const short = adv && adv.below && !adv.ready
        ? ` The verified advance is now ${percentText(adv.percent)} of the new value: ${rupees(adv.shortfall)} more must be verified, or production approved below 40%, before Operations can align production.`
        : ''
      onDecided(`PI V${version.version_number} approved${repriced ? ' with your new prices' : ''} — it is now the PI in force${body.order_amendment ? ', and the Order was amended to its values' : ''}. Operations has been sent it for review.${short}`)
    } finally { setBusy(false) }
  }
  const reject = async () => {
    setBusy(true); setFailure(null)
    try {
      const { error } = await supabase.rpc('reject_order_pi_revision', { p_version_id: version.id, p_reason: reason.trim() })
      if (error) { setFailure('This revision could not be rejected just now.'); return }
      void notifyPiSubmission({ event: 'pi_revision_rejected', submissionId })
      onDecided(`PI V${version.version_number} sent back to Sales with your comments. The current PI is unchanged.`)
    } finally { setBusy(false) }
  }

  return (
    <div className="boe-modal-overlay" role="dialog" aria-modal="true" aria-label={`PI V${version.version_number}`}>
      <div className="boe-modal-sheet" style={{ maxWidth: '1120px' }}>
        <div className="boe-modal-header" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <strong style={{ flex: 1, fontSize: '15px' }}>{version.status === 'pending' ? `Review revised PI V${version.version_number}` : `PI V${version.version_number} · ${versionStatusLabel(version)}`}</strong>
          {/* THIS version's own PDF, rendered from its own content (20270116000000). */}
          {content && !unavailable && workbookPreview !== 'ready' && (
            <>
              <button type="button" className="boe-btn boe-btn-ghost"
                onClick={() => window.open(piVersionPdfHref(orderId, version.id, false), '_blank', 'noopener,noreferrer')}>
                {PI_VERSION_PDF_VIEW_LABEL(version.version_number)}
              </button>
              <button type="button" className="boe-btn boe-btn-ghost" aria-label={`Download PI V${version.version_number} as PDF`}
                onClick={() => window.open(piVersionPdfHref(orderId, version.id, true), '_blank', 'noopener,noreferrer')}>
                {PI_VERSION_PDF_DOWNLOAD_LABEL}
              </button>
            </>
          )}
          <button type="button" className="boe-btn boe-btn-ghost" onClick={onClose} disabled={busy}>Close</button>
        </div>
        <div className="boe-modal-body">
          {workbookPreview === 'loading' && (
            <div role="status" style={{ fontSize: '12.5px', color: colors.muted }}>{WORKBOOK_PREVIEW_LOADING}</div>
          )}
          {unavailable && (
            <div role={workbookPreview === 'failed' ? 'alert' : undefined} style={{ fontSize: '12.5px', color: workbookPreview === 'failed' ? '#A12438' : colors.muted }}>
              {workbookPreview === 'failed'
                ? WORKBOOK_PREVIEW_FAILED
                : version.source_kind === 'workbook' && version.status === 'pending'
                  ? 'This revision is a new workbook. Its contents are read when an Admin approves it; open the workbook from Document history to see it.'
                  : 'The contents of this version were not recorded in the app.'}
            </div>
          )}
          {workbookPreview === 'ready' && (
            <div style={{ fontSize: '12px', color: colors.muted }}>{WORKBOOK_PREVIEW_NOTE}</div>
          )}
          {linesToMatch.length > 0 && (
            <div style={{ fontSize: '12px', color: '#805B0D', background: colors.amberTint, borderRadius: '8px', padding: '8px 10px' }}>
              {linesToMatch.length} line{linesToMatch.length === 1 ? '' : 's'} cannot be matched by item number and are shown as new here;
              approving asks you to match {linesToMatch.length === 1 ? 'it' : 'them'} first: {linesToMatch.map(l => `${l.name} (${l.why})`).join('; ')}.
            </div>
          )}
          {open && content && (() => {
            const note = approvalAdvanceNote(verified, shown?.grandTotal == null ? null : shown.usdRate ? toRupees(shown.grandTotal, shown.usdRate) : shown.grandTotal)
            return note ? (
              <div role="note" style={{ fontSize: '12px', color: '#805B0D', background: colors.amberTint, borderRadius: '8px', padding: '8px 10px' }}>{note}</div>
            ) : null
          })()}
          {version.status === 'pending' && unansweredVersionWarning(liveHandoff, version.version_number) && (
            <div role="note" style={{ fontSize: '12px', color: '#805B0D', background: colors.amberTint, borderRadius: '8px', padding: '8px 10px' }}>
              {unansweredVersionWarning(liveHandoff, version.version_number)}
            </div>
          )}
          {open && version.revision_reason && (
            <div style={{ fontSize: '12.5px' }}><strong>Sales says:</strong> “{version.revision_reason}”</div>
          )}
          {diff && current && content && shown && (
            <PiFullReview current={current} revised={shown} diff={diff} codes={codes} currentLabel={currentVersion === null ? 'in force' : `V${currentVersion}`} revisedLabel={`V${version.version_number}`} photoUrls={photoUrls}
              pricing={priceable && !rejecting && !busy ? {
                editing: typedPrices !== null, typed: typedPrices ?? {},
                sent: Object.fromEntries(content.lines.map(l => [l.id, l.rate])),
                onStart: () => setTypedPrices({}),
                onType: (id, v) => setTypedPrices(p => ({ ...p, [id]: v })),
                onReset: () => setTypedPrices(null),
              } : undefined} />
          )}
          {content && !diff && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
                <thead><tr style={{ textAlign: 'left', color: colors.muted, fontSize: '12px' }}>
                  <th>Product</th><th>Qty</th><th>Price</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                <tbody>
                  {content.lines.map(l => (
                    <tr key={l.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <td style={{ padding: '5px 6px 5px 0' }}><strong>{l.name}</strong>{l.description ? <div style={{ color: colors.muted, fontSize: '12px' }}>{l.description}</div> : null}</td>
                      <td>{l.quantity ?? ''}</td>
                      <td>{l.rate === null ? '' : ownMoney(content.usdRate)(l.rate)}</td>
                      <td style={{ textAlign: 'right' }}>{l.total === null ? '' : ownMoney(content.usdRate)(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ textAlign: 'right', fontWeight: 700, marginTop: '6px' }}>
                Grand total {content.grandTotal === null ? 'not recorded' : ownMoney(content.usdRate)(content.grandTotal)}
              </div>
            </div>
          )}
          {review && (
            <div ref={scrollToIt}>
              <PiLineReview versionNumber={version.version_number} review={review} busy={busy} failure={failure}
                onConfirm={lineMap => { void approve(lineMap) }} onCancel={() => setReview(null)} />
            </div>
          )}
        </div>
        {/* PINNED to the bottom of the window: a long PI must not hide the decision. */}
        {isAdmin && version.status === 'pending' && !review && (
          <div data-review-actions style={{ position: 'sticky', bottom: 0, zIndex: 1, background: '#fff', borderTop: `1px solid ${colors.border}`, padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {failure && <div role="alert" style={{ color: colors.red, fontSize: '12.5px' }}>{failure}</div>}
            {rejecting ? (
              <>
                <label style={{ fontSize: '12px', fontWeight: 600 }}>Your comments for Sales (why it is sent back) *
                  <textarea rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} autoFocus
                    style={{ width: '100%', boxSizing: 'border-box', marginTop: '4px', padding: '7px', borderRadius: '6px', border: `1px solid ${colors.border}` }} />
                </label>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setRejecting(false)} disabled={busy}>Back</button>
                  <button type="button" className="boe-btn boe-btn-primary" disabled={busy || reason.trim() === ''} onClick={() => void reject()}>Send back to Sales</button>
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
                {pricesBad
                  ? <span role="alert" style={{ flex: 1, fontSize: '12px', color: colors.red, minWidth: '200px' }}>Correct the price marked in red first.</span>
                  : <span style={{ flex: 1, fontSize: '12px', color: colors.muted, minWidth: '200px' }}>
                      Passing it on puts V{version.version_number} in force and updates the Order; Operations then reviews it.
                      {repriced && ' Sales and Operations both get your new prices, and the PDF shows them.'}
                    </span>}
                <button type="button" className="boe-btn boe-btn-ghost" onClick={() => setRejecting(true)} disabled={busy}>Send back to Sales…</button>
                <button type="button" className="boe-btn boe-btn-primary" onClick={() => void approve()} disabled={busy || pricesBad || (!content && !unavailable)}>
                  {busy ? 'Passing on…' : `Pass V${version.version_number} to Operations${repriced ? ' with new prices' : ''}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

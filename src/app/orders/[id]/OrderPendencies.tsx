'use client'

// ── PENDING FROM CLIENT, inside the Approvals and pending card ────────────────────
//
// Self-loading on purpose: the Order page's startup reads are counted and
// pinned (orderStartupShape.test.ts), and this is a small list nobody needs for
// first paint. It reads order_pendencies (RLS follows Order visibility) and
// writes only through the RPCs of 20270325000000 / 20270421000000, which
// re-derive who may. `canManage` only decides whether the controls are drawn.
//
// APPROVING (owner, 2026-10-27): the salesperson updates the ERP, chooses the
// ERP screenshot here and presses Approved. The file is uploaded first (the RPC
// refuses a path that names no object), then approve_order_pendency() files it;
// a refusal removes the orphan upload, which the bucket's DELETE policy allows
// only for a file no approval stands on.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import styles from './orderPage.module.css'
import { ChosenFileThumb, ViewLargeButton } from '@/components/ui/ChosenFilePreview'
import {
  ORDER_PENDENCY_SELECT, PENDENCIES_TITLE, PENDENCY_MAX_LENGTH, PENDENCY_NO_PROOF_NOTE,
  addPendencyDraft, checkPendencyScreenshot, describePendencyError, pendencyEvidencePath, splitPendencies,
  type PersistedPendency,
} from '@/lib/orders/orderPendencies'
import {
  APPROVAL_EVIDENCE_BUCKET, EVIDENCE_ACCEPT, EVIDENCE_FIELD_LABEL, EVIDENCE_NOT_VERIFIED_NOTE, EVIDENCE_VIEW_LABEL,
} from '@/lib/orders/orderApprovals'

const approvedOn = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export default function OrderPendencies({ orderId, canManage, onCount }: {
  orderId: string
  canManage: boolean
  /** How many are open, for the card's heading. Must be stable (a state setter). */
  onCount?: (open: number) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<PersistedPendency[] | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // The pendency whose approval panel is open, and the screenshot chosen for it.
  const [approving, setApproving] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)

  // The read itself touches no state; whoever calls it applies the answer.
  const fetchRows = useCallback(async () => {
    const { data, error } = await supabase
      .from('order_pendencies')
      .select(ORDER_PENDENCY_SELECT)
      .eq('order_id', orderId)
      .order('created_at', { ascending: true })
    return error ? null : ((data ?? []) as unknown as PersistedPendency[])
  }, [supabase, orderId])

  const apply = useCallback((next: PersistedPendency[] | null) => {
    setUnreadable(next === null)
    if (next !== null) { setRows(next); onCount?.(splitPendencies(next).open.length) }
  }, [onCount])
  const load = async () => apply(await fetchRows())

  useEffect(() => {
    let live = true
    void fetchRows().then(next => { if (live) apply(next) })
    return () => { live = false }
  }, [fetchRows, apply])

  const run = async (call: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true); setProblem(null)
    const { error } = await call()
    if (error) setProblem(describePendencyError(error.message))
    await load()
    setBusy(false)
  }

  const add = async () => {
    const { list, problem: why } = addPendencyDraft([], text)
    if (why) { setProblem(why); return }
    if (list.length === 0) return
    await run(() => supabase.rpc('add_order_pendencies', { p_order_id: orderId, p_labels: list }))
    setText('')
  }

  const closeApproval = () => { setApproving(null); setFile(null); setProblem(null) }

  const approve = async (pendencyId: string) => {
    const why = checkPendencyScreenshot(file)
    if (why || !file) { setProblem(why); return }
    setBusy(true); setProblem(null)
    const path = pendencyEvidencePath({ orderId, objectId: crypto.randomUUID(), fileName: file.name })
    const { error: uploadError } = await supabase.storage
      .from(APPROVAL_EVIDENCE_BUCKET)
      .upload(path, file, { contentType: file.type })
    if (uploadError) {
      setProblem('The screenshot could not be uploaded. Try again.')
      setBusy(false)
      return
    }
    const { error } = await supabase.rpc('approve_order_pendency', { p_pendency_id: pendencyId, p_evidence_path: path })
    if (error) {
      // The orphan this press just made, and nothing else: the key is a fresh uuid.
      await supabase.storage.from(APPROVAL_EVIDENCE_BUCKET).remove([path])
      setProblem(describePendencyError(error.message))
    } else {
      closeApproval()
    }
    await load()
    setBusy(false)
  }

  const viewProof = async (path: string) => {
    const { data, error } = await supabase.storage.from(APPROVAL_EVIDENCE_BUCKET).createSignedUrl(path, 300)
    if (error || !data?.signedUrl) { setProblem('The screenshot could not be opened.'); return }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  if (unreadable) return null
  if (rows === null) return null
  const { open, cleared } = splitPendencies(rows)
  // Nothing to show and nobody to add: draw nothing, not an empty heading.
  if (open.length === 0 && cleared.length === 0 && !canManage) return null

  return (
    <div className={styles.pend} role="group" aria-label={PENDENCIES_TITLE} id="order-pendencies">
      <div className={styles.pendHead}>
        <b>{PENDENCIES_TITLE}</b>
        {open.length === 0 && <span className={styles.quiet}>None</span>}
      </div>
      {open.length > 0 && (
        <ul className={styles.pendList}>
          {open.map(p => (
            <li key={p.id}>
              <div className={styles.pendItem}>
                <span>{p.label}</span>
                {canManage && (
                  <span>
                    {approving !== p.id && (
                      <button type="button" className={styles.link} disabled={busy} aria-label={`Approve ${p.label}`}
                        onClick={() => { setProblem(null); setFile(null); setApproving(p.id) }}>
                        Approve
                      </button>
                    )}
                    <button type="button" className={`${styles.link} ${styles.linkQuiet}`} disabled={busy} aria-label={`Remove ${p.label}`}
                      onClick={() => void run(() => supabase.rpc('remove_order_pendency', { p_pendency_id: p.id }))}>
                      Remove
                    </button>
                  </span>
                )}
              </div>
              {canManage && approving === p.id && (
                <div className={styles.proof}>
                  <label htmlFor={`pend-proof-${p.id}`}>{EVIDENCE_FIELD_LABEL}</label>
                  <div>
                    <input id={`pend-proof-${p.id}`} type="file" accept={EVIDENCE_ACCEPT} disabled={busy}
                      onChange={e => { setProblem(null); setFile(e.target.files?.[0] ?? null) }} />
                    {file && <><ChosenFileThumb file={file} fallback={null} size={48} /><ViewLargeButton file={file} /></>}
                  </div>
                  <p className={styles.quiet}>{EVIDENCE_NOT_VERIFIED_NOTE}</p>
                  <div>
                    <button type="button" className="boe-btn boe-btn-primary" disabled={busy || !file} onClick={() => void approve(p.id)}>
                      {busy ? 'Approving…' : 'Approved'}
                    </button>
                    <button type="button" className="boe-btn boe-btn-ghost" disabled={busy} onClick={closeApproval}>Cancel</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form className={styles.add} onSubmit={e => { e.preventDefault(); void add() }}>
          <input className="boe-input" value={text} maxLength={PENDENCY_MAX_LENGTH} placeholder="For example: fabric swatch from client" disabled={busy}
            aria-label="Add a pending item" onChange={e => setText(e.target.value)} />
          <button type="submit" className="boe-btn boe-btn-ghost" disabled={busy || text.trim() === ''}>Add</button>
        </form>
      )}
      {problem && <p className={styles.problem} role="alert" style={{ marginTop: 6 }}>{problem}</p>}
      {cleared.length > 0 && (
        <details className={styles.done}>
          <summary>{cleared.length} approved earlier</summary>
          <ul className={styles.pendList}>
            {cleared.map(p => (
              <li key={p.id} className={styles.pendItem}>
                <span>
                  {p.label}
                  <span className={styles.quiet}>
                    {' '}{p.approver?.full_name ?? 'Unknown user'}, {approvedOn(p.cleared_at)}{p.evidence_path ? '' : `. ${PENDENCY_NO_PROOF_NOTE}`}
                  </span>
                </span>
                <span>
                  {p.evidence_path && <button type="button" className={styles.link} onClick={() => void viewProof(p.evidence_path as string)}>{EVIDENCE_VIEW_LABEL}</button>}
                  {canManage && (
                    <button type="button" className={`${styles.link} ${styles.linkQuiet}`} disabled={busy}
                      onClick={() => void run(() => supabase.rpc('reopen_order_pendency', { p_pendency_id: p.id }))}>
                      Reopen
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

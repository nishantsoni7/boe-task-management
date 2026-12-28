'use client'

// OLD ORDERS (BDPI) — owner, 2026-10-29. Orders that were never uploaded into
// the app get the same Payment plan: upload the old PI (workbook or PDF) here, and it
// is kept as BDPI-0001, BDPI-0002, … with its lines, pictures and details.
//
// Who may see / upload is the database's answer (bdpi_list, create_bdpi:
// use_bdpi / edit_bdpi). The capabilities read here only
// decide what is drawn.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useQueryClient } from '@tanstack/react-query'
import { callerModulePermissions, callerProfile } from '@/hooks/queries/usePermissionContext'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { deriveOrdersCapabilities, type OrdersCapabilities } from '@/lib/permissions/orders'
import { formatPaise } from '@/lib/orders/paymentPlan'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import { PI_MAX_WORKBOOK_BYTES } from '@/lib/pi/workbookReader'
import type { UserProfile } from '@/lib/types'

type Row = {
  id: string
  bdpi_no: string
  old_order_no: string
  client_name: string
  grand_total: number | null
  ordered_qty: number
  dispatched_qty: number
  lots_dispatched: number
  has_planned: boolean
}

type PdfCheck = {
  path: string
  fileName: string
  reading: unknown
  preview: {
    old_order_no: string
    client_name: string
    commercial: { total_before_gst: number | null; gst_amount: number | null; grand_total: number | null }
    items: { item_sequence: string; product_name: string | null; quantity: number; rate: number; line_total: number | null }[]
  }
}

const money = (v: number | null) => (v === null ? '—' : formatPaise(Math.round(Number(v) * 100)))

export default function BdpiListPage() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [caps, setCaps] = useState<OrdersCapabilities | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const [q, setQ] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [oldNo, setOldNo] = useState('')
  const [client, setClient] = useState('')
  const [busy, setBusy] = useState(false)
  const [check, setCheck] = useState<PdfCheck | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string; openId?: string } | null>(null)
  // ON A PHONE (owner, 2026-11-05) the list comes first and "New BDPI" opens
  // from the header's + as a sheet from the bottom of the screen. On a desktop
  // the form is drawn above the list as it always was, whatever this says.
  const [uploadOpen, setUploadOpen] = useState(false)

  useEffect(() => {
    if (!uploadOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setUploadOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [uploadOpen])

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('bdpi_list')
    if (error) { setUnreadable(true); return }
    setUnreadable(false)
    setRows((data ?? []) as Row[])
  }, [supabase])

  useEffect(() => {
    let live = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login'); return }
      // Profile and Orders permissions come from what the Orders guard just read when under 30 s old
      // (callerProfile / callerModulePermissions, 2026-11-15): two requests fewer beside this page's own.
      const [me, perms] = await Promise.all([
        callerProfile(qc, session.user.id).then(data => ({ data })),
        callerModulePermissions(qc, supabase, session.user.id, 'orders'),
      ])
      if (!live) return
      const meRow = me.data as UserProfile | null
      if (meRow) setProfile(meRow)
      const c = deriveOrdersCapabilities(meRow?.role, perms)
      setCaps(c)
      if (c.canViewBdpi) await load()
    })()
    return () => { live = false }
  }, [supabase, qc, router, load])

  // A PI is up to 10 MiB and a serverless request body is 4.5 MB, so the file
  // goes straight to private storage and the server reads it there (two calls).
  const callImport = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/orders/bdpi/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    })
    const json = await res.json().catch(() => ({})) as {
      id?: string; bdpiNo?: string; notes?: string[]; message?: string; path?: string; token?: string
      reading?: unknown; preview?: PdfCheck['preview']
    }
    return { ok: res.ok, json }
  }

  const saved = async (json: { id?: string; bdpiNo?: string; notes?: string[] }) => {
    const notes = (json.notes ?? []).join(' ')
    setMessage({ kind: 'ok', text: `${json.bdpiNo} saved.${notes ? ` ${notes}` : ''}`, openId: json.id })
    setCheck(null); setFile(null); setOldNo(''); setClient('')
    await load()
  }

  const confirmPdf = async () => {
    if (!check) return
    setBusy(true); setMessage(null)
    try {
      const done = await callImport({ path: check.path, file_name: check.fileName, old_order_no: oldNo, client_name: client, reading: check.reading })
      if (!done.ok || !done.json.id) {
        setMessage({ kind: 'error', text: done.json.message ?? 'The BDPI could not be saved. Please try again.' })
        return
      }
      await saved(done.json)
    } catch {
      setMessage({ kind: 'error', text: 'The BDPI could not be saved. Please check the connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  const cancelPdf = () => {
    if (check) void callImport({ path: check.path, discard: true }).catch(() => undefined)
    setCheck(null); setMessage(null)
  }

  const upload = async () => {
    if (!file) { setMessage({ kind: 'error', text: 'Choose the PI file first.' }); return }
    if (!/\.(xlsx|pdf)$/i.test(file.name)) { setMessage({ kind: 'error', text: 'Upload the PI as an .xlsx workbook or a PDF.' }); return }
    const isPdf = /\.pdf$/i.test(file.name)
    if (file.size === 0) { setMessage({ kind: 'error', text: 'The file is empty.' }); return }
    if (file.size > PI_MAX_WORKBOOK_BYTES) { setMessage({ kind: 'error', text: 'The file is larger than 10 MB.' }); return }
    setBusy(true); setMessage(null)
    try {
      const prepared = await callImport(isPdf ? { kind: 'pdf' } : {})
      if (!prepared.ok || !prepared.json.path || !prepared.json.token) {
        setMessage({ kind: 'error', text: prepared.json.message ?? 'The PI could not be uploaded. Please try again.' })
        return
      }
      const sent = await supabase.storage.from(ORDER_FILES_BUCKET).uploadToSignedUrl(prepared.json.path, prepared.json.token, file, {
        contentType: isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      if (sent.error) {
        setMessage({ kind: 'error', text: 'The PI could not be uploaded. Please check the connection and try again.' })
        return
      }
      const done = await callImport({ path: prepared.json.path, file_name: file.name, old_order_no: oldNo, client_name: client })
      if (done.ok && done.json.preview) {
        setCheck({ path: prepared.json.path, fileName: file.name, reading: done.json.reading, preview: done.json.preview })
        return
      }
      if (!done.ok || !done.json.id) {
        setMessage({ kind: 'error', text: done.json.message ?? 'The PI could not be uploaded. Please try again.' })
        return
      }
      await saved(done.json)
    } catch {
      setMessage({ kind: 'error', text: 'The PI could not be uploaded. Please check the connection and try again.' })
    } finally {
      setBusy(false)
    }
  }

  const handleSignOut = async () => { await supabase.auth.signOut(); router.replace('/login') }

  const needle = q.trim().toLowerCase()
  const shown = (rows ?? []).filter(r => !needle
    || [r.bdpi_no, r.old_order_no, r.client_name].some(v => v.toLowerCase().includes(needle)))

  return (
    <OrdersLayout profile={profile} title="Sample BDPI" onSignOut={handleSignOut} showRefresh={false}
      phoneSubtitle={rows ? `${rows.length} old order${rows.length === 1 ? '' : 's'}` : undefined}
      actions={caps?.canEditBdpi ? (
        <button type="button" className="boe-phone-only boe-header-icon boe-header-icon--add" aria-label="New BDPI" title="New BDPI"
          aria-haspopup="dialog" aria-expanded={uploadOpen} onClick={() => setUploadOpen(true)}>
          <Plus size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : undefined}>
      <div className="opp-page">
        {caps && !caps.canViewBdpi && (
          <p className="opp-warn" role="alert">You do not have access to old orders. An Admin can switch on Sample BDPI in Control Center.</p>
        )}
        {caps?.canViewBdpi && (
          <>
            <p className="opp-sub bdpi-intro">
              Orders that were never uploaded into the app. Upload the old PI (the usual PI format) to get the same
              Payment plan: dispatch lots, what is paid in account and in cash, and what is still due.
            </p>

            {caps.canEditBdpi && (
              <>
              {uploadOpen && <div className="boe-phone-only boe-psheet-backdrop" aria-hidden="true" onClick={() => setUploadOpen(false)} />}
              <section className={`opp bdpi-upload${uploadOpen ? ' is-open' : ''}`} aria-label="New BDPI">
                <div className="bdpi-upload-head">
                  <h2 className="opp-title">New BDPI</h2>
                  <button type="button" className="boe-phone-only boe-psheet-close" aria-label="Close" onClick={() => setUploadOpen(false)}>
                    <X size={18} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
                <div className="opp-inputs">
                  <label className="opp-field">
                    <span>PI file (.xlsx or .pdf)</span>
                    <input type="file" accept=".xlsx,.pdf" disabled={busy || !!check} onChange={e => { setMessage(null); setFile(e.target.files?.[0] ?? null) }} />
                  </label>
                  <label className="opp-field">
                    <span>Old order number <em>blank = taken from the PI</em></span>
                    <input className="boe-input" value={oldNo} maxLength={60} disabled={busy || !!check} onChange={e => setOldNo(e.target.value)} />
                  </label>
                  <label className="opp-field">
                    <span>Client <em>blank = Bill-to name on the PI</em></span>
                    <input className="boe-input" value={client} maxLength={200} disabled={busy || !!check} onChange={e => setClient(e.target.value)} />
                  </label>
                </div>
                {check && (
                  <>
                    <p className="opp-note" role="status">
                      Read from the PDF. Check it against the PI before saving: <strong>{check.preview.old_order_no}</strong>, {check.preview.client_name}.
                    </p>
                    <div className="opp-scroll">
                      <table className="opp-table">
                        <thead>
                          <tr><th>Product</th><th className="opp-num">Qty</th><th className="opp-num">Price</th><th className="opp-num">Amount</th></tr>
                        </thead>
                        <tbody>
                          {check.preview.items.map(i => (
                            <tr key={i.item_sequence}>
                              <td>{i.product_name}</td>
                              <td className="opp-num">{i.quantity}</td>
                              <td className="opp-num">{money(i.rate)}</td>
                              <td className="opp-num">{money(i.line_total)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr><td colSpan={3}>Total before GST</td><td className="opp-num">{money(check.preview.commercial.total_before_gst)}</td></tr>
                          <tr><td colSpan={3}>GST</td><td className="opp-num">{money(check.preview.commercial.gst_amount)}</td></tr>
                          <tr><td colSpan={3}>Grand total</td><td className="opp-num">{money(check.preview.commercial.grand_total)}</td></tr>
                        </tfoot>
                      </table>
                    </div>
                    <div className="opp-actions">
                      <button type="button" className="boe-btn boe-btn-primary" disabled={busy} onClick={() => void confirmPdf()}>
                        {busy ? 'Saving…' : 'Confirm and create BDPI'}
                      </button>
                      <button type="button" className="opp-link" disabled={busy} onClick={cancelPdf}>Cancel</button>
                    </div>
                  </>
                )}
                {!check && <div className="opp-actions">
                  <button type="button" className="boe-btn boe-btn-primary" disabled={busy || !file} onClick={() => void upload()}>
                    {busy ? 'Reading…' : /\.pdf$/i.test(file?.name ?? '') ? 'Upload and check' : 'Upload and create BDPI'}
                  </button>
                  <span className="opp-hint">Payments recorded in Finance against this old order number are picked up automatically.</span>
                </div>}
                {message && (
                  <p className={message.kind === 'ok' ? 'opp-note' : 'opp-warn'} role={message.kind === 'ok' ? 'status' : 'alert'}>
                    {message.text}{' '}
                    {message.openId && (
                      <button type="button" className="opp-link" onClick={() => router.push(`/orders/bdpi/${message.openId}`)}>Open it</button>
                    )}
                  </p>
                )}
              </section>
              </>
            )}

            <section className="opp bdpi-list" aria-label="Sample BDPI">
              <div className="opp-head">
                <h2 className="opp-title">Sample BDPI{rows ? ` (${rows.length})` : ''}</h2>
                <input className="boe-input boe-list-search" placeholder="Search Sample BDPI" value={q}
                  onChange={e => setQ(e.target.value)} aria-label="Search Sample BDPI" />
              </div>
              {unreadable && <p className="opp-warn" role="alert">The list could not be read. Please reload.</p>}
              {rows === null && !unreadable && <p className="opp-note" role="status">Loading…</p>}
              {rows && shown.length === 0 && <p className="opp-note">{rows.length === 0 ? 'No old orders yet. Upload the first PI under New BDPI.' : 'Nothing matches.'}</p>}
              {shown.length > 0 && (
                <div className="opp-scroll bdpi-scroll">
                  <table className="opp-table opp-bdpi-table">
                    <thead>
                      <tr>
                        <th>BDPI</th><th>Old order</th><th>Client</th>
                        <th className="opp-num">PI total</th>
                        <th className="opp-num">Pieces sent</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map(r => {
                        const done = Number(r.ordered_qty) > 0 && Number(r.dispatched_qty) >= Number(r.ordered_qty)
                        return (
                          <tr key={r.id} className="opp-row-link" tabIndex={0}
                            onClick={() => router.push(`/orders/bdpi/${r.id}`)}
                            onKeyDown={e => { if (e.key === 'Enter') router.push(`/orders/bdpi/${r.id}`) }}>
                            <td><strong>{r.bdpi_no}</strong></td>
                            <td>{r.old_order_no}</td>
                            <td>{r.client_name}</td>
                            <td className="opp-num">{money(r.grand_total)}</td>
                            <td className="opp-num">{Number(r.dispatched_qty)} of {Number(r.ordered_qty)}</td>
                            <td>{done ? 'All sent' : r.has_planned ? 'Lot planned' : r.lots_dispatched > 0 ? `${r.lots_dispatched} lot(s) sent` : 'Nothing sent'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </OrdersLayout>
  )
}

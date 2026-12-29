'use client'

// EDIT PI FOR A CONFIRMED ORDER — the full page (was a modal on the Order).
//
// Who may open it is the database's answer, asked the same way the server asks
// when the edit is submitted: can_propose_order_pi_edit(order). The page only
// declines early and politely; the pi-edits route decides again.
//
// One proposal at a time. While an in-app revision still waits for a decision,
// the editor opens on ITS changes and saving replaces it (20271088000000). A
// revised workbook that waits, or a revision already with Operations, is
// decided first — the rule the Order page's button follows.

import { displayOrderNumber } from '@/lib/orderNumbering'
import { useEffect, useMemo, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useQueryClient } from '@tanstack/react-query'
import { callerModulePermissions, callerProfile } from '@/hooks/queries/usePermissionContext'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { EDIT_PI_LABEL, PiEditor, type WaitingRevision } from '@/components/orders/PiEditor'
import { ADD_CHANGES_LABEL, EDIT_PI_BLOCKED_NOTE } from '@/components/orders/PiVersionsPanel'
import { useOrderDocumentSubmissions } from '../OrderDocumentSubmissions'
import { absenceLine, supportingRow } from '@/lib/orders/orderDocumentSubmissions'
import { editPiReturnHref } from '@/lib/orders/editPiPage'
import { notifyPiSubmission } from '@/lib/notify'
import { deriveOrdersCapabilities } from '@/lib/permissions/orders'
import type { UserProfile } from '@/lib/types'

type OrderRow = {
  id: string
  display_number: string | null
  client_name: string | null
  status: string
  source_order_submission_id: string | null
}

type Access =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'denied'; reason: string }
  | { kind: 'ready'; order: OrderRow; submissionId: string; waiting: WaitingRevision | null; savesStraight: boolean }

/** One line per category for the Attachments section: names, or "None on file". */
function filesLine(row: ReturnType<typeof supportingRow>): string {
  if (row.kind === 'loading') return 'Loading…'
  if (row.kind === 'unavailable') return 'Could not be read'
  if (row.kind === 'none') return 'None on file'
  const names = row.files.map(f => f.file_name)
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

/** "B002,B005" from the address: the products the Approvals tab asks to be ticked. */
const askedFabric = () => {
  const q = new URLSearchParams(window.location.search)
  const list = (key: string) => (q.get(key) ?? '').split(',').map(s => s.trim()).filter(Boolean)
  return { client: list('clientFabric'), boe: list('boeFabric') }
}

export default function EditOrderPiPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [access, setAccess] = useState<Access>({ kind: 'loading' })

  useEffect(() => {
    let live = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login'); return }
      // Profile and Orders permissions come from what the Orders guard just read when under 30 s old
      // (callerProfile / callerModulePermissions, 2026-11-15): one request fewer beside this page's own.
      const [me, orderRes, may, permissions] = await Promise.all([
        callerProfile(qc, session.user.id).then(data => ({ data })),
        supabase.from('orders').select('id, display_number, client_name, status, source_order_submission_id').eq('id', id).maybeSingle(),
        supabase.rpc('can_propose_order_pi_edit', { p_order_id: id }),
        callerModulePermissions(qc, supabase, session.user.id, 'orders'),
      ])
      if (!live) return
      if (me.data) setProfile(me.data as UserProfile)
      const order = orderRes.data as OrderRow | null
      if (orderRes.error || !order) { setAccess({ kind: 'missing' }); return }
      if (!order.source_order_submission_id) {
        setAccess({ kind: 'denied', reason: 'This Order has no PI to edit.' }); return
      }
      if (may.error || may.data !== true) {
        setAccess({ kind: 'denied', reason: 'You cannot edit this PI. Its owner or an Admin can.' }); return
      }
      const { data: open, error: openError } = await supabase.from('order_pi_versions')
        .select('id, version_number, status, source_kind, revision_reason, proposal')
        .eq('order_id', order.id).in('status', ['pending', 'admin_approved']).maybeSingle()
      if (!live) return
      // Unknown is not "nothing waits": the editor would open without the waiting version's changes.
      if (openError) { setAccess({ kind: 'denied', reason: 'This PI could not be read just now. Reload the page and try again.' }); return }
      const v = open as { id: string; version_number: number; status: string; source_kind: string | null; revision_reason: string | null; proposal: WaitingRevision['proposal'] | null } | null
      const waiting = v && v.status === 'pending' && v.source_kind === 'edit' && v.proposal?.payload
        ? { id: v.id, version: v.version_number, reason: v.revision_reason ?? '', proposal: v.proposal } : null
      if (v && !waiting) { setAccess({ kind: 'denied', reason: EDIT_PI_BLOCKED_NOTE }); return }
      setAccess({
        kind: 'ready', order, submissionId: order.source_order_submission_id, waiting,
        savesStraight: deriveOrdersCapabilities(me.data?.role, permissions).canApproveOrderSubmission,
      })
    })()
    return () => { live = false }
  }, [supabase, qc, id, router])

  const ready = access.kind === 'ready' ? access : null
  const docs = useOrderDocumentSubmissions(supabase, ready?.order.id ?? null, ready?.submissionId ?? null)
  const orderHref = `/orders/${id}`

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }

  const title = ready ? `${ready.waiting ? ADD_CHANGES_LABEL(ready.waiting.version) : EDIT_PI_LABEL} · Order ${displayOrderNumber(ready.order.display_number)}`.trim() : EDIT_PI_LABEL

  return (
    <OrdersLayout profile={profile} title={title} onSignOut={handleSignOut} showRefresh={false}>
      {access.kind === 'loading' && <div className="pi-edit-loading" role="status">Opening the PI…</div>}
      {(access.kind === 'missing' || access.kind === 'denied') && (
        <div className="pi-edit-page">
          <div className="pi-edit-card">
            <div className="pi-edit-card-body">
              <p className="pi-edit-denied">{access.kind === 'missing' ? 'This Order could not be found.' : access.reason}</p>
              <Link href={orderHref} className="boe-btn boe-btn-ghost">Back to the Order</Link>
            </div>
          </div>
        </div>
      )}
      {ready && (
        <PiEditor
          supabase={supabase}
          mode="propose"
          submissionId={ready.submissionId}
          orderId={ready.order.id}
          orderNumber={ready.order.display_number}
          waiting={ready.waiting}
          savesStraight={ready.savesStraight}
          fabricFrom={askedFabric()}
          backHref={orderHref}
          context={[`Order ${displayOrderNumber(ready.order.display_number)}`.trim(), ready.order.client_name].filter(Boolean).join(' · ')}
          onDone={outcome => {
            // The proposal's one notification, as the modal used to send it.
            if (outcome === 'proposed') void notifyPiSubmission({ event: 'pi_revision_proposed', submissionId: ready.submissionId })
            // An approver's own revision is already approved: Operations is told, not an Admin.
            if (outcome === 'in_force') void notifyPiSubmission({ event: 'pi_revision_approved', submissionId: ready.submissionId })
            // Replace, so Back from the Order does not reopen the editor (9 Dec 2026).
            router.replace(editPiReturnHref(orderHref, outcome))
          }}
          attachments={{
            designFiles: filesLine(supportingRow(docs, 'design_files', absenceLine(docs.absence, 'design_files', () => null, () => ''))),
            clientPo: filesLine(supportingRow(docs, 'client_po', absenceLine(docs.absence, 'client_po', () => null, () => ''))),
            uploadDocumentsHref: `${orderHref}?upload=documents`,
            // A workbook is a revision of its own: not while another one waits.
            uploadWorkbookHref: ready.waiting ? null : `${orderHref}?upload=pi`,
            note: null,
          }}
        />
      )}
    </OrdersLayout>
  )
}

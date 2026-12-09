'use client'

// EDIT PI FOR A PI DRAFT — the full page (was a modal on the draft).
//
// Who may open it is the database's answer, asked exactly as the draft page and
// the pi-edits route ask it: can_edit_order_submission (the owner, while the PI
// is a draft or returned) or can_admin_edit_order_submission. A PI that is
// already an Order is edited from its Order, as a proposed version.

import { useEffect, useMemo, useState } from 'react'
import { AppLink as Link } from '@/components/ui/AppLink'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useQueryClient } from '@tanstack/react-query'
import { callerProfile } from '@/hooks/queries/usePermissionContext'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { EDIT_PI_LABEL, PiEditor, loadPiContentAsViewer } from '@/components/orders/PiEditor'
import { editPiPageHref, editPiReturnHref } from '@/lib/orders/editPiPage'
import type { PiContent } from '@/lib/orders/piEdit'
import type { UserProfile } from '@/lib/types'

type Draft = { id: string; client_name: string | null; draft_reference: string | null; order_id: string | null }

type Access =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed' }
  | { kind: 'denied'; reason: string; orderId: string | null }
  | { kind: 'ready'; draft: Draft; content: PiContent | null }

export default function EditDraftPiPage() {
  const { submissionId } = useParams<{ submissionId: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [access, setAccess] = useState<Access>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let live = true
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.replace('/login'); return }
      // Profile and Orders permissions come from what the Orders guard just read when under 30 s old
      // (callerProfile / callerModulePermissions, 2026-11-15): one request fewer beside this page's own.
      // The PI itself is read in the same round (9 Dec 2026), so the form draws with the answer instead of reading it again after.
      const [me, subRes, canEdit, canAdmin, content] = await Promise.all([
        callerProfile(qc, session.user.id).then(data => ({ data })),
        supabase.from('order_submissions').select('id, client_name, draft_reference, order_id').eq('id', submissionId).maybeSingle(),
        supabase.rpc('can_edit_order_submission', { p_submission_id: submissionId }),
        supabase.rpc('can_admin_edit_order_submission', { p_submission_id: submissionId }),
        loadPiContentAsViewer(supabase, submissionId),
      ])
      if (!live) return
      if (me.data) setProfile(me.data as UserProfile)
      const draft = subRes.data as Draft | null
      // A read that failed is not a missing PI: it says so and offers the read again.
      if (subRes.error || (canEdit.error && canAdmin.error)) { setAccess({ kind: 'failed' }); return }
      if (!draft) { setAccess({ kind: 'missing' }); return }
      if (draft.order_id) {
        setAccess({ kind: 'denied', reason: 'This PI is approved and in force. It changes only as a new version, proposed from its Order.', orderId: draft.order_id })
        return
      }
      if (canEdit.data !== true && canAdmin.data !== true) {
        setAccess({ kind: 'denied', reason: 'You cannot edit this PI now. Its owner can while it is a draft or returned for changes; an Admin can at any stage before it is an Order.', orderId: null })
        return
      }
      setAccess({ kind: 'ready', draft, content })
    })()
    return () => { live = false }
  }, [supabase, qc, submissionId, router, attempt])

  const draftHref = `/orders/drafts/${submissionId}`
  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.replace('/login')
  }
  const ready = access.kind === 'ready' ? access : null

  return (
    <OrdersLayout profile={profile} title={EDIT_PI_LABEL} onSignOut={handleSignOut} showRefresh={false}>
      {access.kind === 'loading' && <div className="pi-edit-loading" role="status">Opening the PI…</div>}
      {access.kind === 'failed' && (
        <div className="pi-edit-page">
          <div className="pi-edit-card">
            <div className="pi-edit-card-body">
              <p className="pi-edit-denied" role="alert">The PI could not be loaded. Check your connection and try again.</p>
              <button type="button" className="boe-btn boe-btn-primary" onClick={() => { setAccess({ kind: 'loading' }); setAttempt(n => n + 1) }}>Try again</button>
              <Link href={draftHref} className="boe-btn boe-btn-ghost">Back to the PI</Link>
            </div>
          </div>
        </div>
      )}
      {(access.kind === 'missing' || access.kind === 'denied') && (
        <div className="pi-edit-page">
          <div className="pi-edit-card">
            <div className="pi-edit-card-body">
              <p className="pi-edit-denied">{access.kind === 'missing' ? 'This PI could not be found.' : access.reason}</p>
              {access.kind === 'denied' && access.orderId
                ? <Link href={editPiPageHref(access.orderId)} className="boe-btn boe-btn-primary">{EDIT_PI_LABEL} on the Order</Link>
                : <Link href={draftHref} className="boe-btn boe-btn-ghost">Back to the PI</Link>}
            </div>
          </div>
        </div>
      )}
      {ready && (
        <PiEditor
          supabase={supabase}
          mode="apply"
          submissionId={ready.draft.id}
          orderId={null}
          backHref={draftHref}
          preloaded={ready.content}
          context={[ready.draft.draft_reference, ready.draft.client_name].filter(Boolean).join(' · ') || 'PI draft'}
          // The draft page reads the PI afresh and says it was updated. Replace, so Back does not reopen the editor.
          onDone={outcome => router.replace(editPiReturnHref(draftHref, outcome))}
          attachments={{
            designFiles: 'attached on the PI draft',
            clientPo: 'attached on the PI draft',
            uploadDocumentsHref: `${draftHref}#pi-draft-attachments`,
            uploadWorkbookHref: null,
            note: 'To replace the whole workbook on a draft, use Change PI on the draft.',
          }}
        />
      )}
    </OrdersLayout>
  )
}

'use client'

// Duplicate (owner, 10 Dec 2026): from the quotation's ⋯ menu and from each row of the list. It asks "for the same lead or a different
// one?"; a different one opens the usual lead picker (LeadStep). The copy is a new Draft with its own number and is opened at once
// (duplicate.ts does the work). An administrator or the pricing desk also says who the copy is for (12 Dec 2026): a copy used to go to
// whoever pressed the button. The quotation is read under the builder's own key, so from the quotation page it is already there.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { errorText, fetchQuotation, quotationKeys } from '@/lib/quotations/api'
import { duplicateQuotation } from '@/lib/quotations/duplicate'
import { OPEN_FRESH_MS } from '@/lib/quotations/openQuotation'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import { LeadStep, type StartChoice } from './LeadStep'
import { WhoFor } from './SalesPerson'
import { QUOTE_NAME_MAX } from './RenameQuotationDialog'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export function DuplicateQuotationDialog({ supabase, id, userId, canAssign, canAddLead, onClose, onMade }: {
  supabase: Supabase; id: string; userId: string; canAssign: boolean; canAddLead: boolean
  onClose: () => void; onMade: (id: string) => void
}) {
  const qc = useQueryClient()
  const srcQ = useQuery({ queryKey: quotationKeys.one(id), queryFn: () => fetchQuotation(supabase, id), staleTime: OPEN_FRESH_MS, retry: false })
  const base = srcQ.data
  const [chose, setOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  // The copy's own name (11 Dec 2026), asked here so two quotations for one client never read the same.
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const unanswered = canAssign && !owner
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (!busy) onClose() })

  const make = async (leadId: string, ownerId: string | null) => {
    const newId = await duplicateQuotation(supabase, base!, leadId, ownerId, name)
    void qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
    onMade(newId)
  }
  const sameLead = async () => {
    setBusy(true); setErr('')
    try { await make(base!.lead_id!, canAssign && owner !== userId ? owner : null) } catch (e) { setErr(errorText(e)); setBusy(false) }
  }

  // An old quotation with no lead can only go to a lead chosen now.
  if (base && (chose || !base.lead_id)) {
    return <LeadStep supabase={supabase} userId={userId} canAssign={canAssign} canAddLead={canAddLead} initialOwner={owner} title={`Duplicate ${base.quote_no} for…`}
      action="Make the copy" onClose={onClose} onPick={(c: StartChoice) => make(c.lead.id, c.ownerId)}
      hint="The products, rooms, prices and terms are copied. The client's details come from the lead you choose." />
  }

  return (
    <div className={s.scrim} onClick={busy ? undefined : onClose}>
      <div ref={dialogRef} tabIndex={-1} className={s.modal} style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="qdup-title">
        <div className={s.cardHead}><h2 id="qdup-title">Duplicate {base?.quote_no ?? ''}</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
        <div className={s.cardBody} style={{ display: 'grid', gap: 12 }}>
          {srcQ.isError && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{errorText(srcQ.error)}</div>}
          {!base && !srcQ.isError && <div className={`${s.small} ${s.muted}`}>Loading the quotation…</div>}
          {base && <p style={{ margin: 0 }}>A new Draft with its own number, with the same products, rooms, prices and terms. The original is under {base.owner_name ?? 'nobody'}.</p>}
          {base && (
            <label className={s.field}><span>Name for the copy (only BOE sees it)</span>
              <input className={s.input} value={name} maxLength={QUOTE_NAME_MAX} onChange={e => setName(e.target.value)} placeholder="e.g. Budget option" disabled={busy} />
            </label>
          )}
          {base && canAssign && <WhoFor supabase={supabase} userId={userId} value={owner} disabled={busy} onChange={setOwner} />}
          {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
          {base && (
            <div className={s.row} style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className={s.btn} onClick={() => setOther(true)} disabled={busy}>A different lead</button>
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={sameLead} disabled={busy || unanswered} autoFocus>
                {busy ? 'Copying…' : `Same lead (${base.header.client_name || 'this client'})`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

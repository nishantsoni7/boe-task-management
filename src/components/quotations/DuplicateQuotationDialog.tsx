'use client'

// Duplicate (owner, 10 Dec 2026): from the quotation's ⋯ menu. It asks "for the same lead or a different one?"; a different one opens the
// usual lead picker (LeadStep). The copy is a new Draft with its own number and is opened at once (duplicate.ts does the work).

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { errorText, type Quotation } from '@/lib/quotations/api'
import { duplicateQuotation } from '@/lib/quotations/duplicate'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import { LeadStep, type StartChoice } from './LeadStep'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export function DuplicateQuotationDialog({ supabase, base, userId, canAssign, canAddLead, onClose, onMade }: {
  supabase: Supabase; base: Quotation; userId: string; canAssign: boolean; canAddLead: boolean
  onClose: () => void; onMade: (id: string) => void
}) {
  const qc = useQueryClient()
  // An old quotation with no lead can only go to a lead chosen now.
  const [other, setOther] = useState(!base.lead_id)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (!busy) onClose() })

  const make = async (leadId: string, ownerId: string | null) => {
    const id = await duplicateQuotation(supabase, base, leadId, ownerId)
    void qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
    onMade(id)
  }
  const sameLead = async () => {
    setBusy(true); setErr('')
    try { await make(base.lead_id!, null) } catch (e) { setErr(errorText(e)); setBusy(false) }
  }

  if (other) {
    return <LeadStep supabase={supabase} userId={userId} canAssign={canAssign} canAddLead={canAddLead} title={`Duplicate ${base.quote_no} for…`}
      action="Make the copy" onClose={onClose} onPick={(c: StartChoice) => make(c.lead.id, c.ownerId)}
      hint="The products, rooms, prices and terms are copied. The client's details come from the lead you choose." />
  }

  return (
    <div className={s.scrim} onClick={busy ? undefined : onClose}>
      <div ref={dialogRef} tabIndex={-1} className={s.modal} style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="qdup-title">
        <div className={s.cardHead}><h2 id="qdup-title">Duplicate {base.quote_no}</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
        <div className={s.cardBody} style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: 0 }}>A new Draft with its own number, with the same products, rooms, prices and terms. Who is it for?</p>
          {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
          <div className={s.row} style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" className={s.btn} onClick={() => setOther(true)} disabled={busy}>A different lead</button>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={sameLead} disabled={busy} autoFocus>
              {busy ? 'Copying…' : `Same lead (${base.header.client_name || 'this client'})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

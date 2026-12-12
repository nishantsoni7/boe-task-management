'use client'

// Name a quotation (owner, 11 Dec 2026): to tell apart several quotations for one client ("Teak, no fabric", "Budget option"). The name is
// BOE's own: it is never printed and never on the client link (20271007000000). From the list's pencil and the quotation's ⋯ menu.
// Every quotation has one, different from the others on its lead (20271015000000): QuoteNameField asks it wherever one is started.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { errorText, fetchLeadQuotations, leadQuotationsKey, renameQuotation } from '@/lib/quotations/api'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export const QUOTE_NAME_MAX = 80

/** Capitals and extra spaces do not make a name different (the database's unique index says the same). */
const nameKey = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase()

/** The name asked when a quotation is started, checked against the names already on the lead. `ok`: filled in and not taken. */
export function useQuoteName(supabase: Supabase, leadId: string | null, initial = '') {
  const [name, setName] = useState(initial)
  const onLead = useQuery({ queryKey: leadQuotationsKey(leadId ?? ''), queryFn: () => fetchLeadQuotations(supabase, leadId!), enabled: !!leadId, staleTime: 0, retry: false })
  const used = (onLead.data?.quotations ?? []).flatMap(x => (x.quote_name ? [x.quote_name] : []))
  const taken = used.some(n => nameKey(n) === nameKey(name))
  return { name, setName, used, taken, ok: !!name.trim() && !taken }
}

export function QuoteNameField({ field, disabled, autoFocus }: { field: ReturnType<typeof useQuoteName>; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <label className={s.field}><span>Quotation name</span>
        <input className={s.input} value={field.name} maxLength={QUOTE_NAME_MAX} onChange={e => field.setName(e.target.value)} placeholder="e.g. Teak, no fabric"
          required aria-invalid={field.taken || undefined} disabled={disabled} autoFocus={autoFocus} />
      </label>
      <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>
        Say what makes this one different. Only BOE sees it.{field.used.length > 0 && ` Already on this lead: ${field.used.join(' · ')}.`}
      </p>
      {field.taken && <div className={`${s.notice} ${s.noticeBad}`} role="alert">This lead already has a quotation with that name. Use a different one.</div>}
    </div>
  )
}

export function RenameQuotationDialog({ supabase, id, quoteNo, name, expectedUpdatedAt, onClose, onRenamed }: {
  supabase: Supabase; id: string; quoteNo: string; name: string | null
  /** The quotation page sends its save stamp, so its unsaved changes can still be saved after the rename; the list sends none. */
  expectedUpdatedAt?: string
  onClose: () => void; onRenamed: (r: { quote_name: string | null; updated_at: string }) => void
}) {
  const qc = useQueryClient()
  const [value, setValue] = useState(name ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (!busy) onClose() })

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!value.trim()) return
    setBusy(true); setErr('')
    try {
      const r = await renameQuotation(supabase, id, value, expectedUpdatedAt)
      void qc.invalidateQueries({ queryKey: ['quotations', 'list'] })
      onRenamed(r)
    } catch (e) { setErr(errorText(e)); setBusy(false) }
  }

  return (
    <div className={s.scrim} onClick={busy ? undefined : onClose}>
      <div ref={dialogRef} tabIndex={-1} className={s.modal} style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="qren-title">
        <div className={s.cardHead}><h2 id="qren-title">Name {quoteNo}</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
        <form className={s.cardBody} style={{ display: 'grid', gap: 12 }} onSubmit={save}>
          <label className={s.field}><span>Quotation name</span>
            <input className={s.input} value={value} maxLength={QUOTE_NAME_MAX} onChange={e => setValue(e.target.value)} placeholder="e.g. Teak, no fabric" required autoFocus disabled={busy} />
          </label>
          <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>Only BOE sees it: it tells this quotation apart from others for the same client, so no two on one lead share a name. It is never printed or shown to the client.</p>
          {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
          <div className={s.row} style={{ justifyContent: 'flex-end' }}>
            <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !value.trim()}>{busy ? 'Saving…' : 'Save name'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

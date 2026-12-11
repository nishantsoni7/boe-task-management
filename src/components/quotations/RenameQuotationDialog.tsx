'use client'

// Name a quotation (owner, 11 Dec 2026): to tell apart several quotations for one client ("Teak, no fabric", "Budget option"). The name is
// BOE's own: it is never printed and never on the client link (20271007000000). From the list's pencil and the quotation's ⋯ menu.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { errorText, renameQuotation } from '@/lib/quotations/api'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

export const QUOTE_NAME_MAX = 80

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
            <input className={s.input} value={value} maxLength={QUOTE_NAME_MAX} onChange={e => setValue(e.target.value)} placeholder="e.g. Teak, no fabric" autoFocus disabled={busy} />
          </label>
          <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>Only BOE sees it: it tells this quotation apart from others for the same client. It is never printed or shown to the client. Leave it empty for no name.</p>
          {err && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err}</div>}
          <div className={s.row} style={{ justifyContent: 'flex-end' }}>
            <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={busy}>{busy ? 'Saving…' : 'Save name'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

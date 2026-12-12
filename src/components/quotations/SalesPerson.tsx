'use client'

// Whose quotation it is (owner, 12 Dec 2026), for an administrator or the pricing desk only. WhoFor: asked every time they make one, with
// nothing chosen beforehand, so a sales person's quotation is never left under the maker's name by accident. ChangeSalesPersonDialog:
// moves a quotation already made (20271013000000), from the list's Sales person name and the quotation's ⋯ menu.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { createClient } from '@/lib/supabase/client'
import { errorText, fetchMakers, makersKey, setQuotationOwner } from '@/lib/quotations/api'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import s from './quotations.module.css'

type Supabase = ReturnType<typeof createClient>

const useMakers = (supabase: Supabase) => useQuery({ queryKey: makersKey, queryFn: () => fetchMakers(supabase), staleTime: 300_000, retry: false })

/** `value` is the chosen person's id; '' = not answered yet. */
export function WhoFor({ supabase, userId, holderId, value, disabled, onChange }: {
  supabase: Supabase; userId: string
  /** The lead's holder, marked in the list. */
  holderId?: string | null
  value: string; disabled?: boolean
  onChange: (id: string) => void
}) {
  const makers = useMakers(supabase)
  const mine = value === userId
  const [team, setTeam] = useState(value !== '' && !mine)
  return (
    <fieldset className={s.whoFor} disabled={disabled}>
      <legend>Who is this quotation for?</legend>
      <div className={s.row}>
        <button type="button" className={s.fchip} aria-pressed={mine} onClick={() => { setTeam(false); onChange(userId) }}>Me</button>
        <button type="button" className={s.fchip} aria-pressed={team} onClick={() => { setTeam(true); if (mine) onChange('') }}>A sales person</button>
      </div>
      {team && (
        <select className={s.input} aria-label="Sales person" value={mine ? '' : value} onChange={e => onChange(e.target.value)}>
          <option value="">{makers.isLoading ? 'Loading…' : 'Choose the sales person…'}</option>
          {(makers.data ?? []).filter(p => p.id !== userId).map(p => <option key={p.id} value={p.id}>{p.full_name ?? 'Unnamed'}{p.id === holderId ? ' · holds the lead' : ''}</option>)}
        </select>
      )}
      {team && makers.isError && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{errorText(makers.error)}</div>}
    </fieldset>
  )
}

export function ChangeSalesPersonDialog({ supabase, id, quoteNo, ownerId, ownerName, userId, onClose, onChanged }: {
  supabase: Supabase; id: string; quoteNo: string; ownerId: string; ownerName: string | null; userId: string
  onClose: () => void; onChanged: () => void
}) {
  const qc = useQueryClient()
  const makers = useMakers(supabase)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const dialogRef = useDialogFocus<HTMLDivElement>(() => { if (!busy) onClose() })

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!value) return
    setBusy(true); setErr('')
    try {
      await setQuotationOwner(supabase, id, value)
      // The list, the home cards, the lead's quotations and the open quotation all show the sales person.
      void qc.invalidateQueries({ queryKey: ['quotations'] })
      onChanged()
    } catch (e) { setErr(errorText(e)); setBusy(false) }
  }

  return (
    <div className={s.scrim} onClick={busy ? undefined : onClose}>
      <div ref={dialogRef} tabIndex={-1} className={s.modal} style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()} role="dialog" aria-labelledby="qwho-title">
        <div className={s.cardHead}><h2 id="qwho-title">Sales person of {quoteNo}</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} disabled={busy} aria-label="Close">×</button></div>
        <form className={s.cardBody} style={{ display: 'grid', gap: 12 }} onSubmit={save}>
          <label className={s.field}><span>Move it from {ownerName ?? 'nobody'} to</span>
            <select className={s.input} value={value} onChange={e => setValue(e.target.value)} disabled={busy}>
              <option value="">{makers.isLoading ? 'Loading…' : 'Choose the sales person…'}</option>
              {(makers.data ?? []).filter(p => p.id !== ownerId).map(p => <option key={p.id} value={p.id}>{p.full_name ?? 'Unnamed'}{p.id === userId ? ' (me)' : ''}</option>)}
            </select>
          </label>
          <p className={`${s.small} ${s.muted}`} style={{ margin: 0 }}>It will show in their My quotations, and their name, phone and e-mail will be printed on it. The quotation number stays the same.</p>
          {(err || makers.isError) && <div className={`${s.notice} ${s.noticeBad}`} role="alert">{err || errorText(makers.error)}</div>}
          <div className={s.row} style={{ justifyContent: 'flex-end' }}>
            <button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !value}>{busy ? 'Changing…' : 'Change sales person'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

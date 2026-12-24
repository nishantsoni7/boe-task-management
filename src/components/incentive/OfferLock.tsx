'use client'

// The owner locks the page he is looking at as the person's next final offer. Before he confirms he sees what changed
// since the version before, worked out from the two copies; the same list is kept in the history. The database copies
// the page itself and refuses when it moved on since it was opened, so what is locked is what was on the screen.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { offerChanges, offerStanding, offerTime, type OfferCopy } from '@/lib/incentive/senior/offerView'
import { fetchOfferState, lockFinalOffer, ownerKeys } from './ownerClient'
import { OfferHistory } from './OfferHistory'
import s from './incentive.module.css'

export function OfferLock({ docKey, copy, pageAt, figuresAt, person, unsaved, onOpen }: {
  docKey: string
  copy: OfferCopy
  pageAt: string
  figuresAt: string | null
  /** Who the page is shared with; null: nobody yet, so nothing can be locked. */
  person: string | null
  unsaved: boolean
  onOpen: (id: string) => void
}) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ownerKeys.offerState(docKey), queryFn: () => fetchOfferState(docKey), staleTime: 60_000, retry: false })
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const last = q.data?.last
  const changes = useMemo(() => {
    if (!last) return []
    try { return offerChanges(last, copy) } catch { return [] }
  }, [last, copy])
  const lock = useMutation({
    mutationFn: () => lockFinalOffer(docKey, { note, changes, pageAt, figuresAt }),
    onSuccess: async () => {
      setAsking(false)
      setNote('')
      await qc.invalidateQueries({ queryKey: ['incentive'] })
    },
  })

  if (!q.data) {
    return q.error ? <div className={`${s.banner} ${s.bannerErr} ${s.hideOnPrint}`} role="alert">The history of this offer could not be read. {q.error.message}</div> : null
  }
  const { history, same } = q.data
  const newest = history[0]
  const st = newest ? offerStanding(newest, true) : null
  const next = (newest?.version ?? 0) + 1
  const needsNote = !!newest && changes.length === 0
  const why = !person ? 'Share the page with the person first.' : unsaved ? 'Save or reset the figures first.' : same ? 'Nothing has changed since this version.' : null

  return (
    <div className={s.hideOnPrint}>
      <section className={`${s.panel} ${s.offerLock}`} aria-label="Final offer">
        <div className={s.offerHead}>
          <b>{st && newest.version > 0 ? st.title : 'Final offer: not locked yet'}</b>
          {st && newest.version > 0 && <span className={`${s.offerChip} ${st.state === 'accepted' ? s.offerOk : s.offerWait}`}>{st.label}</span>}
          {!asking && <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!!why} onClick={() => { lock.reset(); setAsking(true) }}>Lock as final offer</button>}
        </div>
        <p>
          {newest?.accepted_at ? `Accepted by ${newest.accepted_by_name ?? newest.accepted_name} on ${offerTime(newest.accepted_at)}. ` : ''}
          {why ?? (newest && newest.version > 0
            ? `This page has changed since then. ${person} still sees version ${newest.version} until you lock this one.`
            : `Locking keeps this page exactly as it is and asks ${person} to accept it.`)}
        </p>
        {asking && (
          <div className={s.offerAsk}>
            <h3>Lock version {next} for {person}?</h3>
            {changes.length > 0 && (
              <>
                <p>Figures and terms that change:</p>
                <ul>{changes.map(c => <li key={c.label}>{c.label}: <s>{c.from}</s> → <b>{c.to}</b></li>)}</ul>
              </>
            )}
            <label htmlFor="offer-note">What changed, in your words{needsNote ? '' : ' (optional)'}. {person} will see this.</label>
            <textarea id="offer-note" className={s.textarea} maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
            <p>Once locked, this version can never be edited or deleted. To change anything later, you lock a new version and {person} accepts again.</p>
            {lock.error && <p className={`${s.banner} ${s.bannerErr}`} role="alert">{lock.error.message}</p>}
            <div className={s.offerHead}>
              <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={lock.isPending || (needsNote && !note.trim())} onClick={() => lock.mutate()}>{lock.isPending ? 'Locking…' : `Lock and send to ${person}`}</button>
              <button type="button" className={s.btn} disabled={lock.isPending} onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
      <OfferHistory history={history} onOpen={onOpen} />
    </div>
  )
}

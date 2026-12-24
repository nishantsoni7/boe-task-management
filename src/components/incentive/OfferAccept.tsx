'use client'

// The person accepts the final offer they have just read: a tick, their typed name, one button. The version's id goes
// with it, so a version locked meanwhile is refused and has to be read first.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { acceptMyOffer } from './ownerClient'
import s from './incentive.module.css'

export function OfferAccept({ versionId, version }: { versionId: string; version: number }) {
  const qc = useQueryClient()
  const [read, setRead] = useState(false)
  const [name, setName] = useState('')
  const accept = useMutation({
    mutationFn: () => acceptMyOffer(versionId, name),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['incentive'] }), qc.invalidateQueries({ queryKey: ['for-you', 'work', 'incentive_offer'] })])
    },
  })
  return (
    <section id="accept-offer" className={`${s.panel} ${s.offerLock} ${s.hideOnPrint}`} aria-label="Accept your final offer">
      <h2>Accept your final offer</h2>
      <p>This accepts version {version}, exactly as shown on this page. If anything is unclear, speak to us before you accept.</p>
      <form onSubmit={e => { e.preventDefault(); if (read && name.trim()) accept.mutate() }}>
        <label className={s.checkRow}><input type="checkbox" checked={read} onChange={e => setRead(e.target.checked)} /> <span>I have read this offer and I accept it.</span></label>
        <label htmlFor="offer-name">Your full name</label>
        <input id="offer-name" className={s.input} autoComplete="name" maxLength={120} value={name} onChange={e => setName(e.target.value)} />
        {accept.error && <p className={`${s.banner} ${s.bannerErr}`} role="alert">{accept.error.message}</p>}
        <button type="submit" className={`${s.btn} ${s.btnPrimary}`} disabled={!read || name.trim().length < 2 || accept.isPending}>{accept.isPending ? 'Accepting…' : 'Accept the offer'}</button>
      </form>
    </section>
  )
}

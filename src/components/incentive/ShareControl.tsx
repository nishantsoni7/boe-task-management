'use client'

// The owner shares one structure page with the one person it is about, or stops sharing it. That person then opens it
// at /my-offer, signed in as themselves; the database answers them with their own page and nothing else (one page per
// person, 20271046000000). No person's name is in this file: the names come from the database.

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { OwnerDocListItem } from '@/lib/incentive/senior/ownerApi'
import type { SharePerson } from '@/lib/incentive/senior/offerApi'
import { ownerKeys, shareDoc } from './ownerClient'
import s from './incentive.module.css'

export const MY_OFFER_PATH = '/my-offer'

export function ShareControl({ doc, people }: { doc: OwnerDocListItem; people: SharePerson[] }) {
  const qc = useQueryClient()
  const [pick, setPick] = useState('')
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const share = useMutation({
    mutationFn: (userId: string | null) => shareDoc(doc.doc_key, userId),
    onSuccess: async (_d, userId) => {
      setNote({ ok: true, text: userId ? `Shared. Send them the link: ${window.location.origin}${MY_OFFER_PATH}` : 'Sharing stopped.' })
      setPick('')
      await qc.invalidateQueries({ queryKey: ownerKeys.docs })
    },
    onError: (e: Error) => setNote({ ok: false, text: e.message }),
  })

  const name = (id: string) => people.find(p => p.id === id)?.name ?? 'this person'
  const onShare = () => {
    if (!pick) return
    if (!window.confirm(`Share "${doc.title}" with ${name(pick)}? Only ${name(pick)} will be able to open it, signed in as themselves.`)) return
    share.mutate(pick)
  }
  const onStop = () => {
    if (!window.confirm(`Stop sharing "${doc.title}" with ${doc.shared_name ?? 'this person'}? A final offer they have not accepted yet is withdrawn; one they accepted stays with them.`)) return
    share.mutate(null)
  }

  return (
    <div className={s.shareRow}>
      {doc.shared_with ? (
        <>
          <span className={s.shareOn}>Shared with <b>{doc.shared_name ?? 'one person'}</b>{doc.shared_at ? ` since ${new Date(doc.shared_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}</span>
          <button type="button" className={s.btn} disabled={share.isPending} onClick={onStop}>Stop sharing</button>
        </>
      ) : (
        <>
          <label className="sr-only" htmlFor={`share-${doc.doc_key}`}>Share with</label>
          <select id={`share-${doc.doc_key}`} className={s.input} value={pick} onChange={e => { setPick(e.target.value); setNote(null) }}>
            <option value="">Not shared. Share with…</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!pick || share.isPending} onClick={onShare}>Share</button>
        </>
      )}
      {note && <p className={note.ok ? s.hint : `${s.banner} ${s.bannerErr}`} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
    </div>
  )
}

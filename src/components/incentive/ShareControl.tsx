'use client'

// The owner shares one structure page with the one person it is about, or stops sharing it. That person then opens it
// at /my-offer, signed in as themselves; the database answers them with their own page and nothing else (one page per
// person, 20271046000000). No person's name is in this file: the names come from the database. The two boxes here are
// used by the hub and by the bar on top of a structure page.

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Link2 } from 'lucide-react'
import type { OwnerDocListItem } from '@/lib/incentive/senior/ownerApi'
import type { SharePerson } from '@/lib/incentive/senior/offerApi'
import { shortDay, splitTitle, suggestedPerson } from '@/lib/incentive/senior/offerBoard'
import { ownerKeys, shareDoc } from './ownerClient'
import s from './incentive.module.css'
import h from './ownerHub.module.css'

export const MY_OFFER_PATH = '/my-offer'

/** Copies the link the person opens; says whether it worked, since a browser may refuse. */
export async function copyOfferLink(): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}${MY_OFFER_PATH}`)
    return true
  } catch {
    return false
  }
}

function useShare(docKey: string, onDone: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (userId: string | null) => shareDoc(docKey, userId),
    onSuccess: async () => {
      onDone()
      await Promise.all([ownerKeys.docs, ownerKeys.offerState(docKey)].map(queryKey => qc.invalidateQueries({ queryKey })))
    },
  })
}

/** The browser's own modal: it holds the focus, closes on Escape, and gives the focus back when it goes. */
function Box({ title, done, busy, onClose, children }: { title: string; done?: boolean; busy: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  const leave = () => { if (!busy) onClose() }
  return (
    <dialog ref={ref} className={h.dialog} aria-labelledby="share-title" onCancel={e => { e.preventDefault(); leave() }} onClick={e => { if (e.target === e.currentTarget) leave() }}>
      <div className={h.box}>{done && <span className={h.tick}><Check size={22} strokeWidth={2.4} aria-hidden /></span>}<h2 id="share-title">{title}</h2>{children}</div>
    </dialog>
  )
}

export function ShareDialog({ doc, people, onClose, onOpen }: { doc: OwnerDocListItem; people: SharePerson[]; onClose: () => void; onOpen?: () => void }) {
  const [pick, setPick] = useState(() => suggestedPerson(doc.title, people))
  // Kept from the moment of sharing: the lists behind the box refresh and no longer offer this person.
  const [sharedWith, setSharedWith] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const name = people.find(p => p.id === pick)?.name
  const share = useShare(doc.doc_key, () => setSharedWith(name ?? 'this person'))
  if (sharedWith) {
    return (
      <Box title={`Shared with ${sharedWith}`} done busy={false} onClose={onClose}>
        <p>Send {sharedWith} this link. When the page is final, open it and lock it so {sharedWith} can accept.</p>
        <div className={h.link}>
          <span>{window.location.host}{MY_OFFER_PATH}</span>
          <button type="button" className={s.btn} onClick={async () => setCopied(await copyOfferLink())}>{copied ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}{copied ? 'Copied' : 'Copy'}</button>
        </div>
        {copied === false && <p role="alert">The link could not be copied. Select it and copy it yourself.</p>}
        <div className={h.foot}>
          <button type="button" className={s.btn} onClick={onClose}>Done</button>
          {onOpen && <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={onOpen}>Open page to lock</button>}
        </div>
      </Box>
    )
  }
  return (
    <Box title={`Share “${doc.title}”`} busy={share.isPending} onClose={onClose}>
      <p>Only the person you choose can open it, signed in as themselves.</p>
      <label htmlFor="share-with">Share with</label>
      <select id="share-with" className={s.input} value={pick} disabled={share.isPending} onChange={e => { setPick(e.target.value); share.reset() }}>
        <option value="">Choose a person</option>
        {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {share.error && <p className={`${s.banner} ${s.bannerErr}`} role="alert">{share.error.message}</p>}
      <div className={h.foot}>
        <button type="button" className={s.btn} disabled={share.isPending} onClick={onClose}>Cancel</button>
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={!name || share.isPending} onClick={() => share.mutate(pick)}>{share.isPending ? 'Sharing…' : name ? `Share with ${name}` : 'Share'}</button>
      </div>
    </Box>
  )
}

/** what: what happens to the person's offer, when the caller knows where it stands. */
export function StopSharingDialog({ doc, what, onClose }: { doc: OwnerDocListItem; what?: string; onClose: () => void }) {
  const stop = useShare(doc.doc_key, onClose)
  const name = doc.shared_name ?? splitTitle(doc.title).name
  return (
    <Box title={`Stop sharing with ${name}?`} busy={stop.isPending} onClose={onClose}>
      <p>{what ?? 'A final offer they have not accepted yet is withdrawn; one they accepted stays with them.'}</p>
      {stop.error && <p className={`${s.banner} ${s.bannerErr}`} role="alert">{stop.error.message}</p>}
      <div className={h.foot}>
        <button type="button" className={s.btn} disabled={stop.isPending} onClick={onClose}>Keep sharing</button>
        <button type="button" className={`${s.btn} ${h.danger}`} disabled={stop.isPending} onClick={() => stop.mutate(null)}>{stop.isPending ? 'Stopping…' : 'Stop sharing'}</button>
      </div>
    </Box>
  )
}

/** The sharing line in the owner bar on top of a structure page. */
export function ShareControl({ doc, people }: { doc: OwnerDocListItem; people: SharePerson[] }) {
  const [open, setOpen] = useState<'share' | 'stop' | null>(null)
  const close = () => setOpen(null)
  return (
    <div className={s.shareRow}>
      {doc.shared_with
        ? <span className={s.shareOn}>Shared with <b>{doc.shared_name ?? 'one person'}</b>{doc.shared_at ? ` since ${shortDay(doc.shared_at)}` : ''}</span>
        : <span className={h.notShared}>Not shared yet</span>}
      {doc.shared_with
        ? <button type="button" className={s.btn} onClick={() => setOpen('stop')}>Stop sharing</button>
        : <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => setOpen('share')}>Share</button>}
      {open === 'share' && <ShareDialog doc={doc} people={people} onClose={close} />}
      {open === 'stop' && <StopSharingDialog doc={doc} onClose={close} />}
    </div>
  )
}

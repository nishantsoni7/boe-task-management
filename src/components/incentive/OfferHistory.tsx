'use client'

// The history of a final offer, the same for the owner and the person: every version, who locked and accepted it, when,
// and what changed. Any version can be opened as it was. Nothing here is a figure or a name: all of it comes from the
// database, which keeps each version as an unchangeable copy (20271060000000).

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { offerModel, offerStanding, offerTime, type OfferEntry } from '@/lib/incentive/senior/offerView'
import { fetchOfferVersion, ownerKeys } from './ownerClient'
import { NotAvailable } from './NotAvailable'
import { BlocksBody } from './BlocksBody'
import { StructureBody } from './StructureBody'
import s from './incentive.module.css'

/** The one line that says where a version stands; it prints with the page, so a saved PDF carries it. */
export function OfferStamp({ e, newest }: { e: OfferEntry; newest: boolean }) {
  const st = offerStanding(e, newest)
  return (
    <div className={`${s.offerStamp} ${st.state === 'accepted' ? s.offerOk : ''}`} role="status">
      <b>{st.title}: {st.label.toLowerCase()}</b>
      <span>
        {e.version > 0 ? 'Locked' : 'Shared'} {offerTime(e.locked_at)}{e.locked_by_name ? ` by ${e.locked_by_name}` : ''}.
        {e.accepted_at && ` Accepted ${offerTime(e.accepted_at)} by ${e.accepted_by_name ?? e.accepted_name}, signed “${e.accepted_name}”.`}
      </span>
    </div>
  )
}

export function OfferHistory({ history, onOpen, noPrint }: { history: OfferEntry[]; onOpen: (id: string) => void; noPrint?: boolean }) {
  if (history.length === 0) return null
  return (
    <section className={`${s.panel} ${s.offerHistory} ${noPrint ? s.hideOnPrint : ''}`} aria-label="History of this offer">
      <h2>History of this offer</h2>
      <ol>
        {history.map((e, i) => {
          const st = offerStanding(e, i === 0)
          return (
            <li key={e.id}>
              <div className={s.offerHead}>
                <b>{st.title}</b>
                <span className={`${s.offerChip} ${st.state === 'accepted' ? s.offerOk : st.state === 'waiting' ? s.offerWait : ''}`}>{st.label}</span>
                <button type="button" className={`${s.btn} ${s.hideOnPrint}`} onClick={() => onOpen(e.id)}>Open<span className="sr-only"> {st.title}</span></button>
              </div>
              {e.accepted_at && <p><b>Accepted</b> by {e.accepted_by_name ?? e.accepted_name} on {offerTime(e.accepted_at)}, signed &ldquo;{e.accepted_name}&rdquo;</p>}
              <p><b>{e.version > 0 ? 'Locked' : 'Shared'}</b>{e.locked_by_name ? ` by ${e.locked_by_name}` : ''} on {offerTime(e.locked_at)}</p>
              {e.note && <p><b>What changed:</b> {e.note}</p>}
              {e.changes.length > 0 && (
                <ul>{e.changes.map(c => <li key={c.label}>{c.label}: <s>{c.from}</s> <span aria-hidden>→</span><span className="sr-only"> is now </span> <b>{c.to}</b></li>)}</ul>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** One version, drawn as it was locked, with its stamp. */
export function OfferVersionView({ id, history, onBack }: { id: string; history: OfferEntry[]; onBack: () => void }) {
  const q = useQuery({ queryKey: ownerKeys.offerVersion(id), queryFn: () => fetchOfferVersion(id), staleTime: Infinity, retry: false })
  const model = useMemo(() => (q.data ? offerModel(q.data) : null), [q.data])
  const at = history.findIndex(e => e.id === id)
  return (
    <>
      <div className={`${s.shareRow} ${s.hideOnPrint}`}>
        <button type="button" className={s.btn} onClick={onBack}>Back to the current page</button>
        <button type="button" className={s.btn} disabled={!model} onClick={() => window.print()}>Download this version as PDF</button>
      </div>
      {at >= 0 && <OfferStamp e={history[at]} newest={at === 0} />}
      {q.isLoading && <div className={s.panel} aria-busy="true"><div className={s.stateBox}><p>Opening…</p></div></div>}
      {(q.error || (q.data && !model)) && <NotAvailable />}
      {model && ('layout' in model ? <BlocksBody page={model} /> : <StructureBody model={model} />)}
    </>
  )
}

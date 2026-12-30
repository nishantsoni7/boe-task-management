'use client'

// One choice from its first round to its approval: what the client was shown each time, what everybody said, and what Sales can do now.

import { useState, type ReactNode } from 'react'
import { MATERIAL_LABEL, SOURCE_LABEL, asksSales, dayTime, optionCodes, optionNames, pieces, roundsOf, shortState, shownOption, stateText, turnOf, type FinishEvent, type FinishItem, type FinishOption, type FinishRead } from '@/lib/orders/finishApprovals'
import { cx, Dialog, Shade } from './parts'
import s from './finishes.module.css'

const WHO = { sales: 'Sales', client: 'Client', operations: 'Operations' } as const

export function FinishRounds({ item: i, read, urls, picture, busy, note, actions, onAgain, onProof, onClose }: {
  item: FinishItem; read: FinishRead; urls: Readonly<Record<string, string>>; picture: ReactNode; busy: boolean
  /** Something to settle about this choice, under its state. */
  note?: ReactNode
  /** What this person may do now; empty when only reading. */
  actions: ReactNode
  /** Offers an earlier choice once more. */
  onAgain?: (options: FinishOption[]) => Promise<void>
  onProof: (path: string) => void; onClose: () => void
}) {
  const [asking, setAsking] = useState(false)
  const p = read.products.find(x => x.seq === i.item_sequence), rounds = roundsOf(read.events, i.id), sent = rounds[0]?.n ?? 0
  const turn = asksSales(i) ? 'sales' : turnOf(i)
  const now = i.wish ? `Asks after signing: “${i.wish}”` : i.question && !i.answer ? `Asks: “${i.question}”` : null
  const said = (e: FinishEvent, k: number) => {
    const photo = e.data?.photo ? urls[e.data.photo] : undefined
    return <div key={k} className={cx(s.bubble, s[`b_${e.who}`])}><div><b>{e.who === 'client' ? 'Client' : e.name ? `${e.name}, ${WHO[e.who]}` : WHO[e.who]}</b> <small>{dayTime(e.at)}</small><br />{e.text}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <a href={photo} target="_blank" rel="noreferrer"><img src={photo} alt="The client’s photo" /></a>}</div>
  }
  // What is chosen now and was not sent yet has no round of its own.
  const unsent = ['ready', 'ops_check', 'ops_problem', 'draft'].includes(i.state) && i.options.length > 0
  return (
    <Dialog side busy={busy} onClose={onClose} title={`${p?.name ?? 'Product'}: ${MATERIAL_LABEL[i.material].toLowerCase()}`} sub={[i.part, p?.code, pieces(p?.qty ?? null)].filter(Boolean).join(' · ')} lead={picture} foot={actions}>
      <div className={s.rounds}>
        <div className={cx(s.turn, s[`p_${turn}`])}><b>{stateText(i)}</b>{now && <span>{now}</span>}
          {i.state === 'approved' && <span>{i.approved_name}, {dayTime(i.approved_at)}{i.proof_path && <> · <button type="button" className={s.link} style={{ padding: 0, minHeight: 0 }} onClick={() => onProof(i.proof_path!)}>See the proof</button></>}</span>}
          {i.ops_note && ['ops_problem', 'approved'].includes(i.state) && (i.state === 'ops_problem' || i.wish) && <span>Operations said: {i.ops_note}</span>}
          {i.wish_answer && <span>You told the client: {i.wish_answer}</span>}</div>
        {note}
        {unsent && <div className={s.roundBox}><h3>{sent ? 'Next choice, not sent yet' : 'Chosen, not sent yet'}</h3><Offer i={i} urls={urls} /></div>}
        {rounds.map(r => r.n === 0 ? r.said.length > 0 && <details key={0}><summary className={s.link} style={{ display: 'inline' }}>Before the first round</summary>{r.said.map(said)}</details> : (
          <div key={r.n} className={s.roundBox}>
            <h3>Round {r.n}<span>Sent {dayTime(r.at)}</span></h3>
            {r.options ? <Offer i={{ ...i, options: r.options, picked: r.n === sent && !unsent ? i.picked : null }} urls={urls} state={r.n === sent && !unsent ? shortState(i) : undefined} /> : <b>{r.name || 'What was offered was not kept'}</b>}
            {(r.note || r.terms) && <div className={cx(s.bubble, s.b_sales)}><div><b>Told to the client</b><br />{[r.note, r.terms].filter(Boolean).join(' · ')}</div></div>}
            {r.said.map(said)}
            {onAgain && r.options && (r.n < sent || unsent) && <button type="button" className={s.link} disabled={busy || asking} onClick={() => { setAsking(true); void onAgain(r.options!).finally(() => setAsking(false)) }}>Offer this one again</button>}
          </div>))}
      </div>
    </Dialog>
  )
}

function Offer({ i, urls, state }: { i: Pick<FinishItem, 'options' | 'picked'>; urls: Readonly<Record<string, string>>; state?: string }) {
  const list = i.picked === null ? i.options : [shownOption(i)!]
  return <>{list.map((o, k) => <div key={k} className={s.offer}><Shade option={o} urls={urls} /><div><b>{list.length > 1 ? o.name : optionNames(i)}</b><div className={s.mut}>{[list.length > 1 ? o.code : optionCodes(i), SOURCE_LABEL[o.source]].filter(Boolean).join(' · ')}</div>{state && k === list.length - 1 && <span className={s.state}>{state}</span>}</div></div>)}</>
}

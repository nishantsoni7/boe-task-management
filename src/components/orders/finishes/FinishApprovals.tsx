'use client'

// The Approvals tab of a Confirmed Order (owner, 25 Dec 2026, design version 2): whose turn each finish is, what to do now, and every
// finish by product or by shade. Who may do what is the database's answer (order_finish_read); nothing here decides it.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { istToday } from '@/lib/istDate'
import { createClient } from '@/lib/supabase/client'
import { AppLink as Link } from '@/components/ui/AppLink'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { effective, type FabricFinishData } from '@/lib/orders/fabricFinishCost'
import {
  ALL_APPROVED, CLIENT_CHOOSES, CLIENT_SENDS, MATERIAL_LABEL, asksSales, byFinish, clientChooses, countsOf, day, dayTime, draftsFromPi, draftsOf, many, onlyToReceive, opsMustAnswer, optionCodes, optionNames, piSays, piWords, picturePaths, pieces, roundNo, rowForSeq, sameSupply, shownOption, where,
  type FinishItem, type FinishOption, type FinishRead, type Material, type ProductStage,
} from '@/lib/orders/finishApprovals'
import { acceptFinishes, finishWorkKey, linkAction, salesAction, saveFinishes, signFinishPictures, supplyFinishes } from '@/lib/orders/finishApprovalsApi'
import { ClientFabricNote, clientFabricKey } from '../ClientFabricNote'
import type { ProductViewRow } from '../ProductViews'
import { FinishEditor } from './FinishEditor'
import { FinishList, StageStrip } from './FinishList'
import { FinishMany, type ManyStart } from './FinishMany'
import { FinishRounds } from './FinishRounds'
import { FinishSupply } from './FinishSupply'
import { RecordDialog, SendDialog } from './FinishSend'
import { OpsActions, opsLine } from './OpsActions'
import { cx, matClass, SayDialog, Shade } from './parts'
import s from './finishes.module.css'

type Open = { kind: 'edit'; seq: string; itemId?: string; material?: Material } | ({ kind: 'many' } & ManyStart) | { kind: 'send' | 'remind' | 'record' } | { kind: 'rounds' | 'supply'; id: string } | { kind: Say; item: FinishItem } | null

/** The things Sales writes in a few words. */
type Say = 'answer' | 'reply' | 'wish_no' | 'client_said' | 'sample_sent' | 'ask_ops'
const SAY: Record<Say, { title: string; label: string; action: string; chips?: readonly string[]; start?: string }> = {
  answer: { title: 'Answer Operations', label: 'Your answer', action: 'Send to Operations' },
  reply: { title: 'Answer the client', label: 'Your answer. The client reads it on their page', action: 'Send the answer' },
  wish_no: { title: 'It cannot be changed', label: 'Why. The client reads it on their page', action: 'Tell the client', chips: ['The material is already ordered.', 'Production has started.'] },
  client_said: { title: 'What did the client say?', label: 'In their words. They see it beside the next choice', action: 'Save' },
  sample_sent: { title: 'The sample is on its way', label: 'The client reads this on their page', action: 'Sample sent', start: 'We have sent you the real sample. Please answer when you have seen it.' },
  ask_ops: { title: 'Ask Operations a question', label: 'Your question', action: 'Send to Operations' },
}

export function FinishApprovals({ submissionId, query, rows, piData, onChanged }: {
  submissionId: string; query: UseQueryResult<FinishRead>; rows: readonly ProductViewRow[]; piData: FabricFinishData | null; onChanged?: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const read = query.data
  const [open, setOpen] = useState<Open>(null)
  const [view, setView] = useState<'product' | 'finish'>('product')
  const [stage, setStage] = useState<ProductStage | null>(null)
  const [q, setQ] = useState('')
  const [every, setEvery] = useState(false)
  const [ticked, setTicked] = useState<string[]>([])
  const [added, setAdded] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const paths = useMemo(() => [...new Set([...picturePaths(read?.items ?? []), ...(read?.events ?? []).flatMap(e => [...(e.data?.options ?? []).map(o => o.image_path), e.data?.photo]).filter((p): p is string => !!p)])], [read])
  const signed = useQuery({ queryKey: ['order-finish-pictures', submissionId, paths], enabled: paths.length > 0, staleTime: 45 * 60_000, queryFn: () => signFinishPictures(supabase, paths), placeholderData: old => old })
  const urls = { ...added, ...signed.data }

  if (query.isError) return <div className={s.wrap}><div role="alert" className={s.err}>{query.error.message} <button type="button" className={s.link} onClick={() => void query.refetch()}>Try again</button></div></div>
  if (!read) return <p className="pv-note" role="status">Reading the approvals…</p>

  const rowOf = (seq: string) => rowForSeq(rows, seq)
  const lineOf = (seq: string) => piData?.lines.find(l => l.itemSequence === seq)
  const productOf = (i: FinishItem) => read.products.find(p => p.seq === i.item_sequence)
  const proof = (path: string) => void signFinishPictures(supabase, [path]).then(u => { if (u[path]) window.open(u[path], '_blank', 'noopener') })
  const refresh = async () => { await query.refetch(); void qc.invalidateQueries({ queryKey: finishWorkKey }); void qc.invalidateQueries({ queryKey: clientFabricKey(submissionId) }); onChanged?.() }
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.') } finally { await refresh(); setBusy(false) } }

  const sheet = read.sheet, c = countsOf(read), sales = read.can_sales
  const fromPi = !sheet && piData ? draftsFromPi(piData.lines, new Set(read.products.map(p => p.seq))) : []
  const todo = sales ? read.items.filter(i => ['change', 'sample', 'ops_problem'].includes(i.state) || asksSales(i)) : []
  const qtyOf = (i: FinishItem) => productOf(i)?.qty ?? null
  const opsLists: [string, FinishItem[]][] = read.can_ops ? [['For Operations to answer', read.items.filter(i => opsMustAnswer(i, qtyOf(i)))], ['Waiting for the client’s material', read.items.filter(i => onlyToReceive(i, qtyOf(i)))]] : []
  const edit = (i: FinishItem) => setOpen({ kind: 'edit', seq: i.item_sequence, itemId: i.id })
  const openSales = sales && !sheet?.accepted_at
  const out = read.items.filter(i => i.state === 'with_client'), yes = out.filter(i => i.client_ok).length
  // Late: the day to answer by has passed. Reminded in the last two days: give them time.
  const late = !!sheet?.reply_by && sheet.reply_by < istToday() && !(sheet.reminded_at && sheet.reminded_at.slice(0, 10) >= new Date(Date.parse(`${istToday()}T00:00:00Z`) - 2 * 86_400_000).toISOString().slice(0, 10))
  const chase = sales && !!sheet?.link_on && out.length > 0 && (late || yes === out.length)
  const remind = <button type="button" className={s.btn} onClick={() => setOpen({ kind: 'remind' })}>Remind client</button>
  const waiting = todo.length + (sales && c.ready ? 1 : 0) + (chase ? 1 : 0)
  const again = async (i: FinishItem, options: FinishOption[]) => {
    await run(() => saveFinishes(supabase, submissionId, [{ seq: i.item_sequence, items: draftsOf(read.items, i.item_sequence).map(d => (d.id === i.id ? { ...d, options } : d)) }]))
  }
  const doc = `/orders/finish-sheet/${submissionId}`

  /** What Sales can do on one choice now: in its row, and at the foot of its rounds. */
  const acts = (i: FinishItem, main: boolean) => {
    const b = (label: string, on: () => void, pri = false) => <button key={label} type="button" className={cx(s.btn, pri && main && s.pri)} disabled={busy} onClick={on}>{label}</button>
    const say = (kind: Say) => () => setOpen({ kind, item: i })
    if (i.state === 'approved' && i.wish) return [b('Say no', say('wish_no')), b(sheet?.accepted_at ? 'Ask Operations' : 'Agree to change', () => void run(() => salesAction(supabase, i.id, 'wish_yes')), true)]
    if (asksSales(i)) return [b('Answer', say('reply'), true)]
    if (i.state === 'change') return [b('Offer another', () => edit(i), true)]
    if (i.state === 'sample') return [b('Offer another', () => edit(i)), b('Sample sent', say('sample_sent'), true)]
    if (i.state === 'ops_problem') return [...(i.ops_option ? [] : [b('Answer', say('answer'))]), b('Choose another', () => edit(i), !i.ops_option), ...(i.ops_option ? [b(`Use ${i.ops_option.name}`, () => void run(() => salesAction(supabase, i.id, 'use_suggestion')), true)] : [])]
    return []
  }
  const todoRow = (i: FinishItem, k: number) => {
    const w = `${where(productOf(i)?.name, i.part)}, ${MATERIAL_LABEL[i.material].toLowerCase()}`, sh = shownOption(i), n = roundNo(read.events, i.id), photo = i.wish_photo ?? i.client_photo
    const [what, words] = i.state === 'approved' ? ['asks to change it after signing', i.wish] : asksSales(i) ? ['asks a question', i.question] : i.state === 'change' ? ['wants another', i.client_note] : i.state === 'sample' ? ['wants a real sample', i.client_note] : ['', null]
    return (
      <div key={i.id} className={s.todo}>
        <Shade small option={sh} urls={urls} />
        {i.ops_option && i.state === 'ops_problem' && <><span aria-hidden>→</span><Shade small option={i.ops_option} urls={urls} /></>}
        <div className={s.todoText}>
          <b>{w}: {what ? `the client ${what}` : `Operations has a problem with ${sh?.name ?? 'it'}`}</b>{n > 1 && <i className={s.round}>Round {n}</i>}
          <div>{what ? words ? <><span className={s.words}>“{words}”</span> · </> : null : `${i.ops_note ?? ''}${i.ops_option ? `. Suggests ${i.ops_option.name}${i.ops_option.code ? `, ${i.ops_option.code}` : ''}` : ''}${i.ops_note || i.ops_option ? ' · ' : ''}`}{what && photo ? 'With a photo · ' : ''}{i.state === 'sample' ? 'A request is in Sample Tracking · ' : ''}{i.wish && i.ops_note ? `Operations said no: ${i.ops_note} · ` : ''}{dayTime(i.updated_at)}</div>
        </div>
        <div className={s.acts}><button type="button" className={s.btn} onClick={() => setOpen({ kind: 'rounds', id: i.id })}>{n > 1 ? 'See all rounds' : 'See details'}</button>{acts(i, k === 0)}</div>
      </div>
    )
  }
  const shownTodo = every ? todo : todo.slice(0, 5)

  return (
    <div className={s.wrap}>
      {err && <div role="alert" className={s.err}>{err}</div>}
      {read.order.id && <ClientFabricNote submissionId={submissionId} orderId={read.order.id} canUpdate={sales} />}

      {read.complete ? (
        <div className={s.final}>
          <span className={s.tick}><Check size={22} strokeWidth={3} aria-hidden /></span>
          <div className={s.grow}><h3>{read.items.some(clientChooses) ? 'Ready for production' : ALL_APPROVED}</h3>
            <div>{read.items.some(i => i.wish) ? 'The client asks to change something, see below. ' : read.items.some(clientChooses) ? `The client still chooses and sends the fabric for ${read.items.filter(clientChooses).map(i => where(productOf(i)?.name, i.part)).join('; ')}. Everything else is approved. ` : 'Nothing is pending. '}{sheet?.accepted_at ? `Operations accepted the final list on ${dayTime(sheet.accepted_at)}. A change now needs Operations’ yes first.` : 'Next: Operations accepts the final list.'}</div></div>
          {!sheet?.accepted_at && read.can_ops && <button type="button" className={cx(s.btn, s.pri)} disabled={busy || read.items.some(i => i.wish)} onClick={() => void run(() => acceptFinishes(supabase, submissionId))}>Accept the final list</button>}
          <Link className={s.btn} href={`${doc}?copy=approved`} target="_blank">Approved copy (PDF)</Link>
        </div>
      ) : (
        <StageStrip read={read} stage={stage} onStage={x => { setStage(x); setView('product') }} />
      )}

      {sales && !sheet && (
        <div className={cx(s.box, s.start)}><div className={s.grow}><h3>Choose the fabric, finish, marble or rope for each product</h3>
          <div className={s.mut}>{fromPi.length ? `The PI already names some for ${many(fromPi.length, 'product')}. Bring them in, then add what is missing. One that has only a name comes in empty, because the client approves from a picture.` : 'Tick products that share the same one to do them together. Then send one page to the client for approval.'}</div></div>
          {fromPi.length > 0 && <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void run(() => saveFinishes(supabase, submissionId, fromPi))}>Bring in from the PI</button>}
        </div>
      )}

      {waiting > 0 && (
        <div className={cx(s.box, s.waiting)}>
          <h3>Waiting for you: {waiting}</h3>
          {shownTodo.map(todoRow)}
          {todo.length > 5 && <button type="button" className={s.link} onClick={() => setEvery(x => !x)}>{every ? 'Show fewer' : `Show ${todo.length - 5} more`}</button>}
          {c.ready > 0 && <div className={s.todo}><Shade small option={shownOption(read.items.find(i => i.state === 'ready')!)} urls={urls} /><div className={s.todoText}><b>{many(c.ready, 'choice is', 'choices are')} ready for the client</b><div>The client gets one page. What they approved stays approved.</div></div>
            <div className={s.acts}><button type="button" className={cx(s.btn, !todo.length && s.pri)} disabled={busy} onClick={() => setOpen({ kind: 'send' })}>Send to the client</button></div></div>}
          {chase && <div className={s.todo}><Shade small option={shownOption(out[0])} urls={urls} /><div className={s.todoText}><b>{yes === out.length ? `The client said yes to ${many(yes, 'choice')}, but has not signed` : `The client has not answered ${many(out.length - yes, 'choice')}`}</b>
            <div>{[late && `Asked to answer by ${day(sheet.reply_by)}`, sheet.opened_at ? `Opened ${dayTime(sheet.opened_at)}` : `Not opened yet, sent ${dayTime(sheet.sent_at)}`, sheet.reminded_at && `Reminded ${dayTime(sheet.reminded_at)}`].filter(Boolean).join(' · ')}</div></div><div className={s.acts}>{remind}</div></div>}
        </div>
      )}

      {opsLists.map(([title, items]) => items.length > 0 && (
        <div key={title} className={s.box}>
          <h3 style={{ paddingBottom: 8 }}>{title}</h3>
          {items.map(i => <div key={i.id} className={s.todo}><Shade small option={shownOption(i)} urls={urls} />
            <div className={s.todoText}><b>{where(productOf(i)?.name, i.part)}: {optionNames(i)}</b><div>{pieces(qtyOf(i))} · {opsLine(i, qtyOf(i))}</div></div>
            <OpsActions item={i} product={productOf(i)?.name ?? null} qty={qtyOf(i)} submissionId={submissionId} onDone={refresh} /></div>)}
        </div>
      ))}

      <div className={s.bar}>
        {(!sheet || view === 'product') && <input className={cx(s.in, s.search)} type="search" aria-label="Search product name or code" placeholder="Search product name or code" value={q} onChange={e => setQ(e.target.value)} />}
        {sheet && <div className={s.seg} role="group" aria-label="List">{(['product', 'finish'] as const).map(v => <button key={v} type="button" aria-pressed={view === v} className={cx(view === v && s.segOn)} onClick={() => setView(v)}>{v === 'product' ? 'By product' : 'By material'}</button>)}</div>}
        <span className={s.grow} />
        {sheet && <>
        {sales && c.client > 0 && sheet.link_on && !chase && <><span className={cx(s.mut, s.small)}>{sheet.opened_at ? `Client opened it ${dayTime(sheet.opened_at)}` : 'Client has not opened it yet'}</span>{remind}</>}
        {sheet.token && sheet.issue > 0 && sheet.link_on && <Link className={s.btn} href={`/f/${sheet.token}?staff=1`} target="_blank">Client page</Link>}
        <Link className={s.btn} href={doc} target="_blank">PDF</Link>
        <button type="button" className={s.btn} disabled={busy} onClick={() => void run(async () => (await import('@/lib/orders/finishExcel')).downloadFinishExcel(read, urls, formatOrderOperationalNumber(read.order.number) ?? ''))}>Excel</button></>}
      </div>

      {(!sheet || view === 'product') && <FinishList read={read} urls={urls} edit={openSales} stage={read.complete ? null : stage} q={q} ticked={ticked} onTick={setTicked} picture={seq => rowOf(seq)?.image(true)} says={(seq, m) => piSays(lineOf(seq), m)}
        onAdd={(seq, material) => setOpen({ kind: 'edit', seq, material })} onMany={() => setOpen({ kind: 'many', seqs: ticked })}
        onItem={i => (sales && ['draft', 'ready'].includes(i.state) && !roundNo(read.events, i.id) ? edit(i) : setOpen({ kind: 'rounds', id: i.id }))} />}
      {sheet && view === 'finish' && <div className={s.cards}>
        {byFinish(read.items).map(g => <article key={g[0].id} className={s.card}><Shade option={shownOption(g[0])} urls={urls} /><div className={s.cardText}>
          <span className={matClass(g[0].material)}>{MATERIAL_LABEL[g[0].material]}</span><div className={s.name}>{optionNames(g[0])}</div>{optionCodes(g[0]) && <div>Code <span className={s.code}>{optionCodes(g[0])}</span></div>}
          <div>{g.map(i => where(productOf(i)?.name, i.part)).join(' · ')}</div><div className={s.used}>{[...new Set(g.map(i => i.item_sequence))].map(seq => <span key={seq}>{rowOf(seq)?.image(true)}</span>)}</div><div className={s.mut}>{clientChooses(g[0]) ? CLIENT_CHOOSES : `${g.filter(i => i.state === 'approved').length} approved of ${g.length}`}</div></div></article>)}
      </div>}

      {read.can_ops && read.items.some(i => i.state === 'approved') && <details><summary className={s.link} style={{ display: 'inline' }}>Operations: raise a problem with an approved choice</summary>
        {read.items.filter(i => i.state === 'approved').map(i => <div key={i.id} className={s.todo}><Shade small option={shownOption(i)} urls={urls} /><div className={s.todoText}><b>{where(productOf(i)?.name, i.part)}</b><div>{optionNames(i)}</div></div>
          <OpsActions item={i} product={productOf(i)?.name ?? null} qty={productOf(i)?.qty ?? null} submissionId={submissionId} onDone={refresh} /></div>)}
      </details>}
      {sheet && <div className={s.bar} style={{ gap: 16 }}>
        {sales && c.total > c.done && <button type="button" className={s.link} onClick={() => setOpen({ kind: 'record' })}>The client approved another way</button>}
        {sales && sheet.issue > 0 && <button type="button" className={s.link} disabled={busy} onClick={() => { if (window.confirm('Make a new link? The one the client has now stops working.')) void run(() => linkAction(supabase, submissionId, 'new_link')) }}>Make a new client link</button>}
        {sales && sheet.issue > 0 && sheet.link_on && <button type="button" className={s.link} disabled={busy} onClick={() => { if (window.confirm('Turn off the client’s link? They will not be able to open the page.')) void run(() => linkAction(supabase, submissionId, 'link_off')) }}>Turn off the link</button>}
      </div>}
      {read.events.length > 0 && <details><summary className={s.link} style={{ display: 'inline' }}>Full history</summary><ul className={s.log} style={{ marginTop: 10 }}>
        {read.events.map((e, k) => { const i = read.items.find(x => x.id === e.item_id); return <li key={k}><b>{e.who === 'client' ? 'Client' : e.name ?? 'BOE'}</b> <span className={s.mut}>{dayTime(e.at)}{i ? ` · ${where(productOf(i)?.name, i.part)}, ${MATERIAL_LABEL[i.material].toLowerCase()}` : ''}</span><br />{e.text}</li> })}
      </ul></details>}

      {open?.kind === 'rounds' && (() => { const i = read.items.find(x => x.id === open.id); if (!i) return null
        const main = sales ? acts(i, true) : [], b = (label: string, kind: Say) => <button key={kind} type="button" className={s.btn} disabled={busy} onClick={() => setOpen({ kind, item: i })}>{label}</button>
        const more = !sales ? [] : [
          ...(['ready', 'change'].includes(i.state) && i.options.length ? [b('Ask Operations', 'ask_ops')] : []),
          ...(['with_client', 'change', 'sample'].includes(i.state) || (i.state === 'approved' && openSales && !i.wish) ? [b('The client told me by phone', 'client_said')] : []),
          ...(main.length === 0 || asksSales(i) ? [<button key="open" type="button" className={s.btn} onClick={() => edit(i)}>{i.state === 'approved' && sheet?.accepted_at ? 'Ask to change it' : 'Choose another'}</button>] : [])]
        // The client can send our shade themselves; the approval stays.
        if (sales && i.options.length > 0 && !i.received_at) more.push(<button key="supply" type="button" className={s.btn} disabled={busy} onClick={() => (sameSupply(read.items, i).length ? setOpen({ kind: 'supply', id: i.id }) : void run(() => supplyFinishes(supabase, [i.id], !i.client_supplies_at)))}>{i.client_supplies_at ? 'BOE is supplying it' : CLIENT_SENDS}</button>)
        return <FinishRounds item={i} read={read} urls={urls} picture={rowOf(i.item_sequence)?.image(true)} busy={busy} onClose={() => setOpen(null)} note={i.material === 'fabric' && read.order.id ? <ClientFabricNote submissionId={submissionId} orderId={read.order.id} canUpdate={sales} seq={i.item_sequence} /> : undefined} actions={main.length + more.length > 0 ? <div className={s.panelActs}>{main}{more}</div> : undefined}
          onAgain={openSales && i.state !== 'approved' ? options => again(i, options) : undefined} onProof={proof} /> })()}
      {open?.kind === 'supply' && (() => { const i = read.items.find(x => x.id === open.id); if (!i) return null
        return <FinishSupply item={i} others={sameSupply(read.items, i)} name={x => where(productOf(x)?.name, x.part)} onClose={() => setOpen({ kind: 'rounds', id: i.id })} onSave={async ids => { await supplyFinishes(supabase, ids, !i.client_supplies_at); await refresh() }} /> })()}
      {open?.kind === 'edit' && <FinishEditor key={`${open.seq}:${open.itemId}`} submissionId={submissionId} read={read} start={open} urls={urls} onUrl={(p, u) => setAdded(x => ({ ...x, [p]: u }))} picture={(seq, small) => rowOf(seq)?.image(small)}
        piWords={seq => piWords(lineOf(seq))} metres={seq => { const l = lineOf(seq); return l ? effective(l, 'fabricMetresPerPiece').value : null }} onChanged={refresh} onClose={() => setOpen(null)} onSend={() => setOpen({ kind: 'send' })} onMany={finish => setOpen({ kind: 'many', finish })} />}
      {open?.kind === 'many' && <FinishMany submissionId={submissionId} read={read} start={open} urls={urls} onUrl={(p, u) => setAdded(x => ({ ...x, [p]: u }))} onChanged={() => { setTicked([]); return refresh() }} onClose={() => setOpen(null)} />}
      {(open?.kind === 'send' || open?.kind === 'remind') && <SendDialog submissionId={submissionId} read={read} orderNumber={formatOrderOperationalNumber(read.order.number) ?? ''} remind={open.kind === 'remind'} onChanged={refresh} onClose={() => setOpen(null)} />}
      {open?.kind === 'record' && <RecordDialog submissionId={submissionId} read={read} urls={urls} onChanged={refresh} onClose={() => setOpen(null)} />}
      {open && open.kind in SAY && 'item' in open && (() => { const { kind, item } = open, w = SAY[kind], asked = kind === 'answer' ? item.ops_note : kind === 'reply' ? item.question : kind === 'wish_no' ? item.wish : null
        return <SayDialog {...w} label={asked ? `“${asked}” ${w.label}` : w.label} onClose={() => setOpen(null)} onSubmit={async note => { try { await salesAction(supabase, item.id, kind, note) } finally { await refresh() } }} /> })()}
    </div>
  )
}

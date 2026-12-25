'use client'

// The Approvals tab of a Confirmed Order (owner, 25 Dec 2026, design version 2): whose turn each finish is, what to do now, and every
// finish by product or by shade. Who may do what is the database's answer (order_finish_read); nothing here decides it.

import { useMemo, useState } from 'react'
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { AppLink as Link } from '@/components/ui/AppLink'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { effective, type FabricFinishData } from '@/lib/orders/fabricFinishCost'
import {
  ALL_APPROVED, MATERIAL_LABEL, byFinish, countsOf, dayTime, draftsFromPi, many, optionCodes, optionNames, piWords, picturePaths, pieces, shownOption, where,
  type FinishItem, type FinishRead,
} from '@/lib/orders/finishApprovals'
import { acceptFinishes, finishWorkKey, linkAction, salesAction, saveFinishes, signFinishPictures } from '@/lib/orders/finishApprovalsApi'
import type { ProductViewRow } from '../ProductViews'
import { FinishEditor } from './FinishEditor'
import { FinishMany } from './FinishMany'
import { RecordDialog, SendDialog } from './FinishSend'
import { OpsActions, opsLine, opsMustAnswer, toReceive } from './OpsActions'
import { cx, FinishCard, matClass, SayDialog, Shade } from './parts'
import s from './finishes.module.css'

type Open = { kind: 'edit'; seq: string; itemId?: string } | { kind: 'many' | 'send' | 'remind' | 'record' } | { kind: 'answer'; item: FinishItem } | null

export function FinishApprovals({ submissionId, query, rows, piData, onChanged }: {
  submissionId: string; query: UseQueryResult<FinishRead>; rows: readonly ProductViewRow[]; piData: FabricFinishData | null; onChanged?: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const qc = useQueryClient()
  const read = query.data
  const [open, setOpen] = useState<Open>(null)
  const [view, setView] = useState<'product' | 'finish'>('product')
  const [added, setAdded] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const paths = useMemo(() => picturePaths(read?.items ?? []), [read])
  const signed = useQuery({ queryKey: ['order-finish-pictures', submissionId, paths], enabled: paths.length > 0, staleTime: 45 * 60_000, queryFn: () => signFinishPictures(supabase, paths), placeholderData: old => old })
  const urls = { ...added, ...signed.data }

  if (query.isError) return <div className={s.wrap}><div role="alert" className={s.err}>{query.error.message} <button type="button" className={s.link} onClick={() => void query.refetch()}>Try again</button></div></div>
  if (!read) return <p className="pv-note" role="status">Reading the approvals…</p>

  const rowOf = (seq: string) => rows.find(r => (r.itemSequence?.trim() || r.id) === seq)
  const lineOf = (seq: string) => piData?.lines.find(l => l.itemSequence === seq)
  const productOf = (i: FinishItem) => read.products.find(p => p.seq === i.item_sequence)
  const refresh = async () => { await query.refetch(); void qc.invalidateQueries({ queryKey: finishWorkKey }); onChanged?.() }
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.') } finally { await refresh(); setBusy(false) } }

  const sheet = read.sheet, c = countsOf(read), sales = read.can_sales
  const fromPi = !sheet && piData ? draftsFromPi(piData.lines, new Set(read.products.map(p => p.seq))) : []
  const todo = read.items.filter(i => ['change', 'sample', 'ops_problem'].includes(i.state))
  const opsTodo = read.can_ops ? read.items.filter(i => opsMustAnswer(i, productOf(i)?.qty ?? null) || toReceive(i)) : []
  const tasks = todo.length + (c.ready ? 1 : 0) + (c.noneYet.length ? 1 : 0)
  const edit = (i: FinishItem) => setOpen({ kind: 'edit', seq: i.item_sequence, itemId: i.id })
  const doc = `/orders/finish-sheet/${submissionId}`

  const todoRow = (i: FinishItem) => {
    const w = where(productOf(i)?.name, i.part), sh = shownOption(i)
    return (
      <div key={i.id} className={s.todo}>
        <Shade small option={sh} urls={urls} />
        {i.ops_option && <><span aria-hidden>→</span><Shade small option={i.ops_option} urls={urls} /></>}
        <div className={s.todoText}>
          <b>{w}: {i.state === 'change' ? 'the client wants another' : i.state === 'sample' ? 'the client wants a real sample' : `Operations has a problem with ${sh?.name ?? 'it'}`}</b>
          <div>{i.state === 'ops_problem' ? `${i.ops_note ?? ''}${i.ops_option ? `. Suggests ${i.ops_option.name}${i.ops_option.code ? `, ${i.ops_option.code}` : ''}` : ''}` : i.client_note ? `“${i.client_note}”` : i.client_photo ? 'They sent a photo' : ''}{i.state === 'sample' ? ' A request is in Sample Tracking.' : ''} {dayTime(i.updated_at)}</div>
        </div>
        <div className={s.acts}>
          {i.state === 'ops_problem' && !i.ops_option && <button type="button" className={s.btn} disabled={busy} onClick={() => setOpen({ kind: 'answer', item: i })}>Answer</button>}
          {i.state === 'sample' && <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void run(() => salesAction(supabase, i.id, 'sample_sent'))}>Sample sent</button>}
          <button type="button" className={cx(s.btn, i.state === 'change' && s.pri)} disabled={busy} onClick={() => edit(i)}>{i.state === 'change' ? 'Offer another' : 'Choose another'}</button>
          {i.ops_option && <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void run(() => salesAction(supabase, i.id, 'use_suggestion'))}>Use {i.ops_option.name}</button>}
        </div>
      </div>
    )
  }

  return (
    <div className={s.wrap}>
      {err && <div role="alert" className={s.err}>{err}</div>}

      {read.complete ? (
        <div className={s.final}>
          <span className={s.tick}><Check size={22} strokeWidth={3} aria-hidden /></span>
          <div className={s.grow}><h3>{ALL_APPROVED}</h3>
            <div>Nothing is pending. {sheet?.accepted_at ? `Operations accepted the final list on ${dayTime(sheet.accepted_at)}. A change now needs Operations’ yes first.` : 'Next: Operations accepts the final list.'}</div></div>
          {!sheet?.accepted_at && read.can_ops && <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void run(() => acceptFinishes(supabase, submissionId))}>Accept the final list</button>}
          <Link className={s.btn} href={`${doc}?copy=approved`} target="_blank">Approved copy (PDF)</Link>
        </div>
      ) : (
        <div className={s.counts}>
          <div className={cx(s.count, s.sales, c.sales + c.noneYet.length > 0 && s.countOn)}><b>{c.sales + c.noneYet.length}</b><span>With Sales</span><small>{c.noneYet.length ? `${many(c.noneYet.length, 'product')} with nothing chosen` : 'To choose, send or fix'}</small></div>
          <div className={cx(s.count, s.client)}><b>{c.client}</b><span>With client</span><small>{!c.client ? 'Nothing waiting' : sheet?.opened_at ? `Opened ${dayTime(sheet.opened_at)}` : `Not opened yet, sent ${dayTime(sheet?.sent_at)}`}</small></div>
          <div className={cx(s.count, s.ops)}><b>{c.ops}</b><span>With Operations</span><small>{c.ops ? 'To check first' : 'Nothing waiting'}</small></div>
          <div className={cx(s.count, s.done)}><b>{c.done}</b><span>Approved</span><small>of {many(c.total, 'finish', 'finishes')}</small></div>
        </div>
      )}

      {sales && !sheet && (
        <div className={s.box}>
          <h3>Start the client’s approvals</h3>
          <p style={{ margin: '4px 0 10px' }}>{fromPi.length ? `The PI already names finishes for ${many(fromPi.length, 'product')}. Bring them in, then add what is missing. A finish that has only a name comes in empty, because the client approves from a picture.` : 'Choose the finishes for each product, then send one page to the client.'}</p>
          <div className={s.bar}>
            {fromPi.length > 0 && <button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => void run(() => saveFinishes(supabase, submissionId, fromPi))}>Bring in from the PI</button>}
            <button type="button" className={cx(s.btn, !fromPi.length && s.pri)} disabled={busy || !read.products.length} onClick={() => setOpen({ kind: 'edit', seq: read.products[0].seq })}>Choose product by product</button>
            <button type="button" className={s.btn} disabled={busy} onClick={() => setOpen({ kind: 'many' })}>One finish, many products</button>
          </div>
        </div>
      )}

      {sales && sheet && tasks > 0 && (
        <div className={s.box}>
          <h3 style={{ paddingBottom: 8 }}>{tasks === 1 ? 'Do this now' : `Do these ${tasks} now`}</h3>
          {todo.map(todoRow)}
          {c.ready > 0 && <div className={s.todo}><div className={s.todoText}><b>{many(c.ready, 'finish is', 'finishes are')} ready for the client</b><div>They go together on one page.</div></div>
            <div className={s.acts}><button type="button" className={cx(s.btn, s.pri)} disabled={busy} onClick={() => setOpen({ kind: 'send' })}>Send to the client</button></div></div>}
          {c.noneYet.length > 0 && <div className={s.todo}><div className={s.todoText}><b>{many(c.noneYet.length, 'product has', 'products have')} nothing chosen</b><div>{c.noneYet.slice(0, 5).map(p => p.name).join(', ')}{c.noneYet.length > 5 ? '…' : ''}</div></div>
            <div className={s.acts}><button type="button" className={s.btn} onClick={() => setOpen({ kind: 'edit', seq: c.noneYet[0].seq })}>Choose now</button></div></div>}
        </div>
      )}

      {opsTodo.length > 0 && (
        <div className={s.box}>
          <h3 style={{ paddingBottom: 8 }}>For Operations to answer</h3>
          {opsTodo.map(i => <div key={i.id} className={s.todo}><Shade small option={shownOption(i)} urls={urls} />
            <div className={s.todoText}><b>{where(productOf(i)?.name, i.part)}: {optionNames(i)}</b><div>{pieces(productOf(i)?.qty ?? null)} · {opsLine(i, productOf(i)?.qty ?? null)}</div></div>
            <OpsActions item={i} product={productOf(i)?.name ?? null} qty={productOf(i)?.qty ?? null} submissionId={submissionId} onDone={refresh} /></div>)}
        </div>
      )}

      {sheet && <div className={s.bar}>
        <button type="button" aria-pressed={view === 'product'} className={cx(s.btn, view === 'product' && s.on)} onClick={() => setView('product')}>By product</button>
        <button type="button" aria-pressed={view === 'finish'} className={cx(s.btn, view === 'finish' && s.on)} onClick={() => setView('finish')}>By finish</button>
        <span className={s.grow} />
        {sales && !sheet.accepted_at && <button type="button" className={s.btn} onClick={() => setOpen({ kind: 'many' })}>One finish, many products</button>}
        {sales && c.client > 0 && sheet.link_on && <button type="button" className={s.btn} onClick={() => setOpen({ kind: 'remind' })}>Remind client</button>}
        {sheet.token && sheet.issue > 0 && sheet.link_on && <Link className={s.btn} href={`/f/${sheet.token}?staff=1`} target="_blank">Client page</Link>}
        <Link className={s.btn} href={doc} target="_blank">PDF</Link>
        <button type="button" className={s.btn} disabled={busy} onClick={() => void run(async () => (await import('@/lib/orders/finishExcel')).downloadFinishExcel(read, urls, formatOrderOperationalNumber(read.order.number) ?? ''))}>Excel</button>
      </div>}

      {sheet && view === 'product' && <div>
        {read.products.map(p => {
          const items = read.items.filter(i => i.item_sequence === p.seq)
          return (
            <div key={p.seq} className={s.product}>
              <div className={s.who}>{rowOf(p.seq)?.image(true)}<div style={{ minWidth: 0 }}><b>{p.name}</b><div className={cx(s.mut, s.small)}>{p.code}<br />{pieces(p.qty)}</div>
                {sales && !sheet.accepted_at && <button type="button" className={s.link} aria-label={`Choose finishes for ${p.name ?? 'this product'}`} onClick={() => setOpen({ kind: 'edit', seq: p.seq })}>{items.length ? 'Edit finishes' : 'Choose finishes'}</button>}</div></div>
              <div className={s.cards}>
                {items.map(i => <FinishCard key={i.id} item={i} urls={urls} onOpen={sales ? () => edit(i) : undefined}>
                  {i.proof_path && <button type="button" className={s.link} onClick={() => void signFinishPictures(supabase, [i.proof_path!]).then(u => { if (u[i.proof_path!]) window.open(u[i.proof_path!], '_blank', 'noopener') })}>Proof</button>}
                </FinishCard>)}
                {!items.length && <span className={s.mut}>{sheet.no_finish.includes(p.seq) ? 'No finish needed' : `Nothing chosen yet${piWords(lineOf(p.seq)) ? `. The PI says ${piWords(lineOf(p.seq))}` : ''}`}</span>}
              </div>
            </div>
          )
        })}
      </div>}
      {sheet && view === 'finish' && <div className={s.cards}>
        {byFinish(read.items).map(g => <article key={g[0].id} className={s.card}><Shade option={shownOption(g[0])} urls={urls} /><div className={s.cardText}>
          <span className={matClass(g[0].material)}>{MATERIAL_LABEL[g[0].material]}</span><div className={s.name}>{optionNames(g[0])}</div>{optionCodes(g[0]) && <div>Code <span className={s.code}>{optionCodes(g[0])}</span></div>}
          <div>{g.map(i => where(productOf(i)?.name, i.part)).join(' · ')}</div><div className={s.mut}>{many(g.filter(i => i.state === 'approved').length, 'approved', 'approved')} of {g.length}</div></div></article>)}
      </div>}

      {read.can_ops && c.done > 0 && <details><summary className={s.link} style={{ display: 'inline' }}>Operations: raise a problem with an approved finish</summary>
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

      {open?.kind === 'edit' && <FinishEditor key={`${open.seq}:${open.itemId}`} submissionId={submissionId} read={read} start={open} urls={urls} onUrl={(p, u) => setAdded(x => ({ ...x, [p]: u }))} picture={seq => rowOf(seq)?.image(false)}
        piWords={seq => piWords(lineOf(seq))} metres={seq => { const l = lineOf(seq); return l ? effective(l, 'fabricMetresPerPiece').value : null }} onChanged={refresh} onClose={() => setOpen(null)} onSend={() => setOpen({ kind: 'send' })} />}
      {open?.kind === 'many' && <FinishMany submissionId={submissionId} read={read} urls={urls} onUrl={(p, u) => setAdded(x => ({ ...x, [p]: u }))} onChanged={refresh} onClose={() => setOpen(null)} />}
      {(open?.kind === 'send' || open?.kind === 'remind') && <SendDialog submissionId={submissionId} read={read} orderNumber={formatOrderOperationalNumber(read.order.number) ?? ''} remind={open.kind === 'remind'} onChanged={refresh} onClose={() => setOpen(null)} />}
      {open?.kind === 'record' && <RecordDialog submissionId={submissionId} read={read} urls={urls} onChanged={refresh} onClose={() => setOpen(null)} />}
      {open?.kind === 'answer' && <SayDialog title="Answer Operations" label={open.item.ops_note ?? 'Your answer'} action="Send to Operations" onClose={() => setOpen(null)} onSubmit={async note => { try { await salesAction(supabase, open.item.id, 'answer', note) } finally { await refresh() } }} />}
    </div>
  )
}

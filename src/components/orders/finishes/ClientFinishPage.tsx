'use client'

// What the client opens from the link (owner, 25 Dec 2026, design version 2): large pictures, an answer on each choice, one
// signature at the end. The same link carries every later round: what is new, what is with us, what is approved. On a phone one product at a time; on a computer all of them. Every tap is saved at once, so they can stop and return.

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft } from 'lucide-react'
import { LoadingScreen } from '@/components/ui/atoms'
import { toJpeg } from '@/lib/inventory/images'
import { formatOrderOperationalNumber } from '@/lib/orders/orderProductCodes'
import { FINISH_TYPE_LABEL, LETTERS, MATERIAL_LABEL, YOU_SEND, byFinish, day, dayTime, many, onChair, optionCodes, optionFinish, optionNames, pieces, sameShade, shownOption, where, type ClientItem, type FinishOption, type Material } from '@/lib/orders/finishApprovals'
import { ChairPreview, noSave } from './ChairPreview'
import { DocumentPage, LOGO, type DocProps } from './FinishDocument'
import { cx } from './parts'
import s from './client.module.css'
/* eslint-disable @next/next/no-img-element */

const PHONE = '(max-width: 767px)'
const usePhone = () => useSyncExternalStore(f => { const m = window.matchMedia(PHONE); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => window.matchMedia(PHONE).matches, () => false)

function useClientSheet() {
  const { token } = useParams<{ token: string }>()
  const staff = useSearchParams().get('staff') === '1'
  const q = useQuery<DocProps>({
    queryKey: ['client-finishes', token], retry: 1, staleTime: Infinity,
    queryFn: async () => {
      const res = await fetch(`/api/finishes/${token}${staff ? '?staff=1' : ''}`).catch(() => null)
      const body = await res?.json().catch(() => null)
      if (!res?.ok) throw new Error(body?.message ?? 'The page could not be read. Please check your internet and try again.')
      return body
    },
  })
  return { token, staff, q }
}

function Message({ text, retry }: { text: string; retry?: () => void }) {
  return <div className={s.page}><div className={s.msg}><img src={LOGO} alt="Best of Exports" style={{ height: 90 }} /><p role="alert">{text}</p>{retry && <button type="button" className={s.btn} onClick={retry}>Try again</button>}</div></div>
}

export function ClientFinishPdf() {
  const { token, staff, q } = useClientSheet()
  if (q.isError) return <Message text={q.error.message} retry={() => void q.refetch()} />
  return q.data ? <DocumentPage {...q.data} back={`/f/${token}${staff ? '?staff=1' : ''}`} /> : <LoadingScreen />
}

/** What a client can write: ask for another, ask a question, or ask to change what they signed. */
type Ask = 'change' | 'question' | 'wish'
type Act = { action: 'approve' | 'undo' | 'sample' | 'withdraw' | 'unwish' | Ask; items: string[]; pick?: number; note?: string; photo?: string | null }

export function ClientFinishPage() {
  const { token, staff, q } = useClientSheet()
  const phone = usePhone()
  const [step, setStep] = useState(-1) // a phone's product; -1 is the welcome
  const [by, setBy] = useState<'product' | 'finish'>('product')
  const [signing, setSigning] = useState(false)
  const [signedNow, setSignedNow] = useState<number | null>(null)
  const [ask, setAsk] = useState<{ kind: Ask; items: ClientItem[] } | null>(null)
  const [big, setBig] = useState<{ url: string; o: FinishOption; chair: { material: Material; src: string } | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { window.scrollTo(0, 0) }, [step, signing, signedNow])

  if (q.isError && !q.data) return <Message text={q.error.message} retry={() => void q.refetch()} />
  if (!q.data) return <LoadingScreen />
  const { sheet, urls, productUrls } = q.data
  const no = formatOrderOperationalNumber(sheet.number) ?? ''
  const items = sheet.items, open = items.filter(i => i.state === 'with_client'), agreed = open.filter(i => i.client_ok), left = open.filter(i => !i.client_ok)
  const approved = items.filter(i => i.state === 'approved'), withBoe = items.filter(i => i.state === 'with_boe')
  const yes = approved.length + agreed.length
  const url = (p?: string) => (p ? urls[p] : undefined)
  const nameOf = (i: ClientItem) => where(sheet.products.find(p => p.seq === i.seq)?.name, i.part)
  const products = sheet.products.filter(p => items.some(i => i.seq === p.seq))
  // Later rounds: only what is open comes first.
  const steps = products.filter(p => open.some(i => i.seq === p.seq))
  const again = approved.length + withBoe.length > 0 || open.some(i => (i.round ?? 0) > 1)

  const send = async (body: object): Promise<boolean> => {
    setBusy(true); setErr('')
    try {
      const res = await fetch(`/api/finishes/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
      if (!res?.ok) { setErr((await res?.json().catch(() => null))?.message ?? 'That was not saved. Please check your internet and try again.'); if (res?.status === 409) await q.refetch(); return false }
      await q.refetch(); return true
    } finally { setBusy(false) }
  }
  const act = (a: Act) => send(a)

  const prod = (seq: string) => productUrls[seq] && <img className={s.lp} src={productUrls[seq]} alt="" />
  const card = (i: ClientItem, group: ClientItem[] = [i]) => (
    <Card key={i.id} i={i} group={group} pictures={by === 'finish' ? [...new Set(group.flatMap(x => productUrls[x.seq] ?? []))] : []} where={group.length > 1 || by === 'finish' ? group.map(nameOf).join(', ') : null} urls={urls} busy={busy} readOnly={staff}
      onAct={act} onAsk={kind => setAsk({ kind, items: kind === 'change' ? group : [i] })} onBig={(url, o) => setBig({ url, o, chair: onChair(i.material, o) ? { material: i.material, src: `/api/finishes/${token}/chair?item=${i.id}&n=${i.options.indexOf(o)}` } : null })} />
  )
  const section = (p: (typeof products)[number]) => {
    const mine = items.filter(i => i.seq === p.seq && !(phone && step >= 0 && open.length > 0 && i.state === 'approved')).sort((a, b) => Number(b.state === 'with_client') - Number(a.state === 'with_client')), simple = mine.filter(i => i.state === 'with_client' && !i.client_ok && i.options.length === 1)
    return (
      <section key={p.seq} className={s.sec}>
        <div className={s.who}>{productUrls[p.seq] && <img className={s.ppic} src={productUrls[p.seq]} alt={p.name ?? ''} />}<div style={{ minWidth: 0 }}><h2>{p.name}</h2><div className={s.mut}>{[pieces(p.qty), p.code].filter(Boolean).join(' · ')}</div>
          {!staff && simple.length > 1 && <button type="button" className={s.link} style={{ padding: 0 }} disabled={busy} onClick={() => void act({ action: 'approve', items: simple.map(i => i.id) })}>Approve all {simple.length}</button>}</div></div>
        <div className={s.cards}>{mine.map(i => card(i))}</div>
      </section>
    )
  }
  const dialogs = <>
    {ask && <AskSheet {...ask} same={ask.kind === 'change' ? sameShade(items, ask.items) : []} nameOf={nameOf} urls={urls} busy={busy} err={err} token={token} onClose={() => { setAsk(null); setErr('') }} onSend={async a => { if (await act(a)) setAsk(null) }} />}
    {big && <Over label={big.o.name} onClose={() => setBig(null)}>
      {big.chair ? <><ChairPreview swatch={big.url} chair={big.chair.src} name={big.o.name} material={big.chair.material} />
        <div className={s.li} style={{ padding: 0, border: 0 }}><div><b>{big.o.name}</b><br />{[big.o.code, big.o.finish && `${FINISH_TYPE_LABEL[big.o.finish]} finish`].filter(Boolean).join(' · ')}</div></div></>
        : <img className={s.big} src={big.url} alt={big.o.name} {...noSave} />}</Over>}
  </>
  const pdf = (copy = false) => <a className={s.btn} href={`/f/${token}/pdf?${[staff && 'staff=1', copy && 'copy=approved'].filter(Boolean).join('&')}`}>{copy ? 'Download the signed copy' : 'Download as PDF'}</a>
  /** One line of a list: what is with us (it can still be corrected) or approved (a change can be asked). */
  const line = (i: ClientItem) => { const u = url(shownOption(i)?.image_path), mine = i.state === 'with_boe'; return (
    <div key={i.id} className={s.li}>{prod(i.seq)}{u && <img src={u} alt="" />}<div style={{ flex: 1, minWidth: 0 }}><b>{nameOf(i)}</b><br />
      {mine ? i.can_edit ? <><span className={s.wait}>{i.sample ? 'You asked for a real sample' : 'You asked for another'}</span>{i.client_note && <><br />“{i.client_note}”</>}</> : 'We are preparing the next step.'
        : <>{optionNames(i)} <span className={s.nb}>{optionCodes(i)}</span>{i.client_supplies && <><br /><span className={s.wait}>{YOU_SEND}</span></>}{i.wish ? <><br /><span className={s.wait}>You asked to change it: “{i.wish}”</span></> : i.wish_answer ? <><br />Our answer: {i.wish_answer}</> : null}</>}</div>
      {!staff && (mine ? i.can_edit && <button type="button" className={s.link} aria-label={`Edit your request for ${nameOf(i)}`} onClick={() => setAsk({ kind: 'change', items: [i] })}>Edit</button>
        : <button type="button" className={s.link} aria-label={`${i.wish ? 'Take back your request' : 'Ask to change'} for ${nameOf(i)}`} disabled={busy} onClick={() => (i.wish ? void act({ action: 'unwish', items: [i.id] }) : setAsk({ kind: 'wish', items: [i] }))}>{i.wish ? 'Take it back' : 'Ask to change'}</button>)}</div>) }
  const part = (title: string, xs: ClientItem[]) => xs.length > 0 && <div><div className={s.lab} style={{ marginBottom: 6 }}>{title}</div><div className={s.list}>{xs.map(line)}</div></div>
  const later = approved.length > 0 && !staff && <div className={s.note}>Changed your mind? Ask soon. Once we order the material or start production, a change may affect the price and the delivery, or may not be possible.</div>
  const error = err && !ask ? <div role="alert" className={s.err}>{err}</div> : null

  // Nothing left for the client, or they have just signed.
  if ((signedNow !== null || !open.length) && !signing) return (
    <div className={s.page}>
      <div className={s.done}><span className={s.tick}><Check size={34} strokeWidth={2.6} aria-hidden /></span>
        <h1>{sheet.complete ? 'Thank you, everything is approved' : signedNow !== null ? `Thank you, ${many(signedNow, 'choice is', 'choices are')} approved` : 'Nothing to approve right now'}</h1>
        {sheet.signed && <div>Signed by {sheet.signed.name}<br />{dayTime(sheet.signed.at)}</div>}</div>
      <div className={s.narrow}>
        {error}{sheet.complete && <p style={{ margin: 0 }}>We will make your order with these fabrics and finishes.</p>}
        {open.length > 0 && <button type="button" className={cx(s.btn, s.pri)} onClick={() => { setSignedNow(null); setStep(-1) }}>{many(open.length, 'choice')} still to answer</button>}
        {part('With Best of Exports', withBoe)}
        {approved.length > 0 && pdf(true)}
        {part('Approved', approved)}{later}
      </div>{dialogs}
    </div>
  )

  if (signing) return (
    <div className={s.page}><Sign prod={prod} agreed={agreed} left={left.length} nameOf={nameOf} urls={urls} busy={busy} err={err} onBack={() => { setSigning(false); setErr('') }}
      onSign={async name => { const n = agreed.length; if (await send({ action: 'sign', items: agreed.map(i => i.id), name })) { setSigning(false); setSignedNow(n) } }} /></div>
  )

  const toggle = <div className={s.row}>{(['product', 'finish'] as const).map(k => <button key={k} type="button" aria-pressed={by === k} className={cx(s.chip, by === k && s.chipOn)} onClick={() => setBy(k)}>{k === 'product' ? 'By product' : 'By material'}</button>)}</div>
  const signBtn = !staff && <button type="button" className={cx(s.btn, s.dark)} disabled={busy || !agreed.length} onClick={() => { setSigning(true); setErr('') }}>Check and sign{agreed.length ? ` ${agreed.length}` : ''}</button>
  const bar = <div className={s.bar}><div className={s.in}>
    {phone && step >= 0 && <button type="button" className={s.link} style={{ textDecoration: 'none', color: 'inherit', padding: 0, display: 'inline-flex', alignItems: 'center' }} onClick={() => setStep(step - 1)}><ChevronLeft size={18} aria-hidden />Back</button>}
    <b style={{ fontWeight: 500 }}>{yes} of {items.length} approved</b>
    <div className={s.track} role="progressbar" aria-label="Approved" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={yes}><div style={{ width: `${(yes / items.length) * 100}%` }} /></div>
    {!phone && toggle}{!phone && signBtn}
  </div></div>
  const head = <header className={s.top}><div className={s.in}><img src={LOGO} alt="Best of Exports" /><div className={s.grow}><h1>{again ? (left.length === 1 ? 'One thing to check' : left.length ? 'A few things to check' : 'All answered, please sign') : 'Your fabrics and finishes, ready to approve'}</h1>
    <div>Order {no}{sheet.client ? ` for ${sheet.client}` : ''}{sheet.reply_by ? ` · please answer by ${day(sheet.reply_by)}` : ''}</div></div>{!phone && pdf()}</div></header>
  const preview = staff && <div className={s.in} style={{ paddingTop: 14 }}><div className={s.note}>This is what the client sees. Only the client can answer, from their own link.</div></div>
  const groups = byFinish(items.filter(i => i.state === 'with_client'))

  if (phone && step < 0 && by === 'product' && again) return <div className={s.page}>{head}{preview}
    <div className={s.narrow} style={{ gap: 16, paddingTop: 18 }}>{error}
      <div><div className={s.lab} style={{ marginBottom: 6 }}>{left.length ? 'New for you' : 'Ready to sign'}</div><div className={s.list}>{(left.length ? left : agreed).map(i => { const u = url(shownOption(i)?.image_path); return <div key={i.id} className={s.li}>{prod(i.seq)}{u && <img src={u} alt="" />}<div style={{ minWidth: 0 }}><b>{nameOf(i)}</b><br />{optionNames(i)}{i.asked && <><br /><span className={s.mut}>You asked: “{i.asked}”</span></>}{i.answer && <><br /><span className={s.wait}>We answered your question</span></>}</div></div> })}</div></div>
      {part('With Best of Exports', withBoe)}{part('Approved', approved)}</div>
    <div className={s.foot}>{left.length === 0 && signBtn}<button type="button" className={cx(s.btn, left.length > 0 && s.pri)} onClick={() => setStep(0)}>{left.length ? 'Check now' : 'Look again'}</button><div className={s.mut}>What you approved stays approved.</div></div>{dialogs}</div>
  if (phone && step < 0 && by === 'product') {
    const seen = byFinish(again ? open : items).map(g => url(shownOption(g[0])?.image_path)).filter(Boolean).slice(0, 9)
    return <div className={s.page} style={{ display: 'flex', flexDirection: 'column' }}>{head}{preview}
      <div className={s.in} style={{ paddingTop: 20, paddingBottom: 20, display: 'flex', flexDirection: 'column', gap: 16, flex: 1, width: '100%' }}>
        {error}<div className={s.mosaic}>{seen.map(u => <img key={u} src={u} alt="" />)}</div>
        <div>{many(products.length, 'product')}, {many(items.length, 'choice')}. {left.length ? `${left.length} to answer.` : 'All answered, please sign.'}</div>
        <div className={s.mut}>Look at each picture, approve it or ask for another, then sign once. Your answers are saved as you go.{sheet.salesperson ? ` Any question? Ask ${sheet.salesperson}.` : ''}</div></div>
      <div className={s.foot}>{left.length === 0 && signBtn}<button type="button" className={cx(s.btn, left.length > 0 && s.pri)} onClick={() => setStep(0)}>{left.length ? 'Start' : 'Look again'}</button>
        <div className={s.row}><button type="button" className={s.btn} style={{ flex: 1, padding: '0 8px' }} onClick={() => setBy('finish')}>Approve by material</button><span style={{ flex: 1, display: 'grid' }}><a className={s.btn} style={{ padding: '0 8px' }} href={`/f/${token}/pdf${staff ? '?staff=1' : ''}`}>See the PDF</a></span></div></div>{dialogs}</div>
  }
  if (phone && by === 'product') {
    const p = steps[Math.min(step, steps.length - 1)] ?? steps[0], at = steps.indexOf(p), last = at === steps.length - 1
    return <div className={s.page}>{bar}<div className={s.in} style={{ paddingTop: 12 }}><div className={s.lab}>Product {at + 1} of {steps.length}</div>{error}{section(p)}</div>
      <div className={s.foot}>{!last ? <button type="button" className={cx(s.btn, s.dark)} onClick={() => setStep(at + 1)}>Next: {steps[at + 1].name}</button> : staff ? <button type="button" className={s.btn} onClick={() => setStep(-1)}>Back to the start</button> : signBtn}
        {last && left.length > 0 && !staff && <div className={s.mut}>{many(left.length, 'choice')} not answered yet. You can sign the others now.</div>}</div>{dialogs}</div>
  }
  return <div className={s.page}>{!phone && head}{bar}{preview}
    <div className={s.in} style={{ paddingTop: 10, paddingBottom: 40 }}>{phone && <div style={{ padding: '8px 0' }}>{toggle}</div>}{error}
      {by === 'finish' ? <><h2 style={{ fontSize: 27, padding: '16px 0' }}>Approve once for every product that uses it</h2><div className={s.cards}>{groups.map(g => card(g[0], g))}</div></>
        : [...products].sort((a, b) => Number(steps.includes(b)) - Number(steps.includes(a))).map(section)}
      <p className={s.mut}>Colours on screen can differ from the real material. If the exact shade matters, ask for a real sample.</p></div>
    {phone && <div className={s.foot}>{signBtn}</div>}{dialogs}</div>
}

function Card({ i, group, pictures, where: used, urls, busy, readOnly, onAct, onAsk, onBig }: {
  i: ClientItem; group: ClientItem[]; pictures: readonly string[]; where: string | null; urls: Readonly<Record<string, string>>; busy: boolean; readOnly: boolean
  onAct: (a: Act) => Promise<boolean>; onAsk: (kind: Ask) => void; onBig: (url: string, o: FinishOption) => void
}) {
  const [pick, setPick] = useState<number | null>(null)
  const ids = group.map(x => x.id), choose = i.options.length > 1 && i.picked === null
  const shots = choose ? i.options : [shownOption(i)!]
  const ok = group.every(x => x.client_ok || x.state === 'approved')
  const later = i.state === 'with_client' && !ok, before = later && i.previous?.image_path ? urls[i.previous.image_path] : null
  return (
    <article className={s.card}>
      <div className={s.shots}>{shots.map((o, k) => o?.image_path && urls[o.image_path] ? <button key={k} type="button" className={s.shot} style={{ padding: 0 }} aria-label={onChair(i.material, o) ? `See ${o.name} on a chair` : `See ${o.name} larger`} onClick={() => onBig(urls[o.image_path!], o)}><img className={s.shot} src={urls[o.image_path]} alt={o.name} {...noSave} />{onChair(i.material, o) && <span className={s.onChair}>See on a chair</span>}</button> : <div key={k} className={s.shot} />)}</div>
      <div className={s.body}>
        <div><div className={s.lab}>{MATERIAL_LABEL[i.material]}{used ? '' : ` · ${i.part}`}{later && (i.round ?? 0) > 1 ? ` · choice ${i.round}` : ''}</div><h3>{choose ? `Pick ${i.options.map((_, k) => LETTERS[k]).join(' or ')}` : optionNames(i)}</h3>{!choose && optionCodes(i) && <div className={cx(s.mut, s.code)}>Code <b>{optionCodes(i)}</b></div>}{!choose && optionFinish(i) && <div className={s.mut}>{optionFinish(i)}</div>}{used && <div style={{ marginTop: 4 }}>For {used}</div>}{pictures.length > 0 && <div className={s.used}>{pictures.map(u => <img key={u} src={u} alt="" />)}</div>}</div>
        {(before || (later && i.asked)) && <div className={s.li} style={{ padding: 0, border: 0 }}>{before && <img src={before} alt="" style={{ opacity: .75 }} />}<div style={{ minWidth: 0 }}>{before && <span className={s.mut}>Before: {i.previous!.name}</span>}{before && i.asked && <br />}{i.asked && <>You said: “{i.asked}”</>}</div></div>}
        {i.client_supplies && <div className={s.note}>{YOU_SEND}.</div>}
        {(i.note || i.terms) && <div className={s.note}>{[i.note, i.terms].filter(Boolean).map(x => <div key={x}>{x}</div>)}</div>}
        {later && i.question && <div className={s.said}><div>You asked: “{i.question}”</div><b>{i.answer ? `Our answer: ${i.answer}` : 'We will answer here. You can still approve.'}</b></div>}
        {i.state === 'with_boe' ? <div className={s.note}><b style={{ fontWeight: 500 }}>With us now.</b> {i.sample ? 'You asked for a real sample. ' : ''}{i.client_note ? `You asked: “${i.client_note}”` : i.sample ? '' : 'We will send you the next step.'}{i.can_edit && !readOnly && <button type="button" className={s.link} style={{ display: 'block', padding: 0 }} disabled={busy} onClick={() => onAsk('change')}>Edit your request</button>}</div>
          : ok ? <div className={s.row} style={{ flexWrap: 'nowrap' }}><div className={s.ok}><Check size={18} strokeWidth={2.6} aria-hidden />Approved</div>{i.state === 'with_client' && !readOnly && <button type="button" className={s.link} disabled={busy} onClick={() => void onAct({ action: 'undo', items: ids })}>Undo</button>}{i.state === 'approved' && !i.wish && !readOnly && <button type="button" className={s.link} disabled={busy} onClick={() => onAsk('wish')}>Ask to change</button>}</div>
            : readOnly ? <div className={s.mut}>Waiting for the client</div> : <>
              {choose && <div role="radiogroup" aria-label={`Pick one for ${i.part}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{i.options.map((o, k) => <label key={k} className={cx(s.opt, pick === k && s.optOn)}><input type="radio" name={i.id} checked={pick === k} onChange={() => setPick(k)} />{o.image_path && <img src={urls[o.image_path]} alt="" />}<span>Option {LETTERS[k]}<br /><b style={{ fontWeight: 500 }}>{o.name}</b>{o.code ? ` · ${o.code}` : ''}{o.finish ? ` · ${FINISH_TYPE_LABEL[o.finish]}` : ''}</span></label>)}</div>}
              <button type="button" className={cx(s.btn, s.pri)} disabled={busy || (choose && pick === null)} onClick={() => void onAct({ action: 'approve', items: ids, ...(pick !== null ? { pick } : {}) })}>{choose ? pick === null ? 'Pick one' : `Approve ${LETTERS[pick]}` : group.length > 1 ? `Approve for ${group.length}` : 'Approve'}</button>
              <div className={s.two}><button type="button" className={s.btn} disabled={busy} onClick={() => onAsk('change')}>{choose ? 'Neither' : i.asked ? 'Still not right' : 'Ask for another'}</button><button type="button" className={s.btn} disabled={busy} onClick={() => onAsk('question')}>Ask a question</button></div></>}
        {ok && i.wish && <div className={s.note}>You asked to change it: “{i.wish}”. What you signed stays until we agree.{!readOnly && <button type="button" className={s.link} style={{ display: 'block', padding: 0 }} disabled={busy} onClick={() => void onAct({ action: 'unwish', items: [i.id] })}>Take it back</button>}</div>}
        {ok && !i.wish && i.wish_answer && <div className={s.note}>Our answer: {i.wish_answer}</div>}
      </div>
    </article>
  )
}

function Over({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal(); ref.current?.scrollTo(0, 0) }, []) // the browser scrolls down to the first button
  return <dialog ref={ref} aria-label={label} onClose={onClose} style={{ border: 0, padding: 0, background: 'none', maxWidth: '100vw', maxHeight: '100dvh', margin: 'auto' }}>
    <div className={cx(s.page, s.sheet)} style={{ minHeight: 0 }}>{children}<button type="button" className={s.btn} onClick={() => ref.current?.close()}>Close</button></div></dialog>
}

const WISHES = ['Lighter', 'Darker', 'Different colour', 'Different material'] as const
const SAMPLE = 'Send me a real sample first'
const TITLE: Record<Ask, string> = { change: 'What would you like instead?', question: 'What would you like to know?', wish: 'What would you like to change?' }
function AskSheet({ kind, items, same, nameOf, urls, busy, err, token, onSend, onClose }: { kind: Ask; items: ClientItem[]; same: ClientItem[]; nameOf: (i: ClientItem) => string; urls: Readonly<Record<string, string>>; busy: boolean; err: string; token: string; onSend: (a: Act) => Promise<void>; onClose: () => void }) {
  // A request not answered yet opens with their own words in it.
  const first = items[0], editing = !!first.can_edit, back = kind === 'change' && first.previous ? `Go back to ${first.previous.name}` : null
  const chips = kind === 'question' ? [] : [...WISHES, ...(back ? [back] : []), ...(kind === 'change' && !first.sample ? [SAMPLE] : [])]
  const [also, setAlso] = useState<string[]>([])
  const [wish, setWish] = useState<string | null>(null)
  const [note, setNote] = useState(editing ? first.client_note ?? '' : '')
  const [file, setFile] = useState<File | null>(null)
  const [own, setOwn] = useState('')
  const [up, setUp] = useState(false)
  const go = async () => {
    setOwn('')
    let photo: string | null = null
    if (file && wish !== SAMPLE) {
      setUp(true)
      try {
        const form = new FormData(); form.set('file', await toJpeg(file))
        const res = await fetch(`/api/finishes/${token}/photo`, { method: 'POST', body: form }), body = await res.json().catch(() => null)
        if (!res.ok) throw new Error(body?.message)
        photo = body.path
      } catch (e) { setOwn((e instanceof Error && e.message) || 'The photo was not added. Please try again.'); setUp(false); return }
      setUp(false)
    }
    const ids = [...items.map(i => i.id), ...also]
    await onSend(wish === SAMPLE ? { action: 'sample', items: ids, note: note.trim() } : { action: kind, items: ids, note: [wish, note.trim()].filter(Boolean).join('. ').slice(0, 400), photo })
  }
  return (
    <Over label={TITLE[kind]} onClose={onClose}>
      <div><div className={s.lab}>{MATERIAL_LABEL[first.material]} · {optionNames(first)}</div><h2>{TITLE[kind]}</h2><div className={s.mut}>For {items.map(nameOf).join(', ')}</div></div>
      {kind === 'wish' && <div className={s.note}>What you signed stays until we agree. A change now may affect the price and the delivery, or may not be possible.</div>}
      {chips.length > 0 && <div className={s.row}>{chips.map(w => <button key={w} type="button" aria-pressed={wish === w} className={cx(s.chip, wish === w && s.chipOn)} onClick={() => setWish(wish === w ? null : w)}>{w}</button>)}</div>}
      <label className={s.field}>{kind === 'question' ? 'Your question' : 'Tell us more, if you like'}<textarea rows={3} maxLength={kind === 'question' || !wish ? 400 : 350} value={note} onChange={e => setNote(e.target.value)} /></label>
      {same.length > 0 && <div className={s.field}>Use it for these too?<div className={s.list} style={{ fontWeight: 400 }}>{same.map(i => { const u = shownOption(i)?.image_path; return <label key={i.id} className={s.li} style={{ cursor: 'pointer' }}>{u && urls[u] && <img src={urls[u]} alt="" />}<span style={{ flex: 1, minWidth: 0 }}><b>{nameOf(i)}</b><br />Has the same {MATERIAL_LABEL[i.material].toLowerCase()}</span><input type="checkbox" className={s.tickIn} checked={also.includes(i.id)} onChange={e => setAlso(x => (e.target.checked ? [...x, i.id] : x.filter(y => y !== i.id)))} /></label> })}</div></div>}
      {kind !== 'question' && wish !== SAMPLE && <label className={s.field}>Add a photo, if you have one<input type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>}
      {(err || own) && <div role="alert" className={s.err}>{own || err}</div>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || up || (!wish && !note.trim() && !file)} onClick={() => void go()}>{busy || up ? 'Sending…' : 'Send to Best of Exports'}</button>
      {kind === 'change' && (editing ? <button type="button" className={s.btn} disabled={busy || up} onClick={() => void onSend({ action: 'withdraw', items: [first.id] })}>Take my request back</button> : <div className={s.mut}>You can edit this until we send you a new choice.</div>)}
    </Over>
  )
}

function Sign({ prod, agreed, left, nameOf, urls, busy, err, onSign, onBack }: { prod: (seq: string) => ReactNode; agreed: ClientItem[]; left: number; nameOf: (i: ClientItem) => string; urls: Readonly<Record<string, string>>; busy: boolean; err: string; onSign: (name: string) => Promise<void>; onBack: () => void }) {
  const [name, setName] = useState('')
  const [sure, setSure] = useState(false)
  return (
    <form className={s.narrow} onSubmit={e => { e.preventDefault(); void onSign(name.trim()) }}>
      <div><button type="button" className={s.link} style={{ padding: 0 }} onClick={onBack}>Back</button><h1>Check once, then sign</h1></div>
      <div className={s.list}>{agreed.map(i => { const o = shownOption(i); return <div key={i.id} className={s.li}>{prod(i.seq)}{o?.image_path && urls[o.image_path] && <img src={urls[o.image_path]} alt="" />}<div style={{ flex: 1, minWidth: 0 }}><b>{o?.name}</b> {o?.code}<br /><span className={s.mut}>{nameOf(i)}, {MATERIAL_LABEL[i.material].toLowerCase()}</span></div><Check size={18} color="#1F5239" aria-label="Approved" /></div> })}</div>
      {left > 0 && <div className={s.note}>{many(left, 'choice is', 'choices are')} not answered yet. You can sign these now and answer the rest later, from the same link.</div>}
      <label className={s.field}>Your full name<input autoComplete="name" maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className={s.check}><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} />I approve these fabrics and finishes. I know that natural materials vary a little, and that a change after production starts may affect the price and the delivery date.</label>
      {err && <div role="alert" className={s.err}>{err}</div>}
      <button type="submit" className={cx(s.btn, s.pri)} disabled={busy || !sure || !name.trim() || !agreed.length}>{busy ? 'Signing…' : `Sign and approve ${many(agreed.length, 'choice')}`}</button>
    </form>
  )
}

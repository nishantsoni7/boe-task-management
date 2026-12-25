'use client'

// Sending the ready finishes to the client, reminding them, and writing down an approval they gave another way.

import { useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { istToday } from '@/lib/istDate'
import {
  LETTERS, MATERIAL_LABEL, clientMessage, countsOf, many, optionNames, roundNo, where, type FinishRead,
} from '@/lib/orders/finishApprovals'
import { linkAction, recordApproval, salesAction, sendFinishes, storeFinishFile } from '@/lib/orders/finishApprovalsApi'
import { cx, Dialog, Shade } from './parts'
import s from './finishes.module.css'

const inDays = (n: number) => new Date(Date.parse(`${istToday()}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const SAME = 'No change in price or delivery'
export const clientLink = (token: string) => `${window.location.origin}/f/${token}`

export function SendDialog({ submissionId, read, orderNumber, remind, onChanged, onClose }: {
  submissionId: string; read: FinishRead; orderNumber: string; remind: boolean; onChanged: () => Promise<unknown>; onClose: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const c = countsOf(read)
  const [replyBy, setReplyBy] = useState(read.sheet?.reply_by && read.sheet.reply_by > istToday() ? read.sheet.reply_by : inDays(5))
  const [sent, setSent] = useState<number | null>(remind ? c.client : null)
  const [again] = useState((read.sheet?.issue ?? 0) > 0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  // The client has seen another choice here before, so they must read whether the new one changes the price or the delivery.
  const [offered] = useState(() => (remind ? [] : read.items.filter(i => i.state === 'ready' && roundNo(read.events, i.id) > 0)))
  const [terms, setTerms] = useState<Record<string, string>>({})
  const said = offered.every(i => terms[i.id]?.trim())
  const token = read.sheet?.token
  const text = sent !== null && token ? clientMessage({ number: orderNumber, client: read.order.client, link: clientLink(token), waiting: c.client, replyBy: remind ? read.sheet?.reply_by ?? null : replyBy || null, reminder: remind, again }) : ''
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.') } finally { setBusy(false) } }
  const told = () => { if (remind) void run(async () => { await linkAction(supabase, submissionId, 'reminded'); await onChanged() }) }
  return (
    <Dialog narrow title={remind ? 'Remind the client' : sent === null ? `Send ${many(c.ready, 'choice')} to the client` : 'Now share the page with the client'} busy={busy} onClose={onClose} foot={<>
      <span className={s.grow} />
      {sent === null ? <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !c.ready || !said} onClick={() => void run(async () => { await Promise.all(offered.map(i => salesAction(supabase, i.id, 'terms', terms[i.id].trim()))); const n = await sendFinishes(supabase, submissionId, replyBy || null); await onChanged(); setSent(n) })}>{busy ? 'Preparing…' : 'Make the client’s page'}</button> : <>
        <button type="button" className={s.btn} onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); told() }, () => setErr('Could not copy. Select the message and copy it.'))}>{copied ? 'Copied' : 'Copy the message'}</button>
        <a className={cx(s.btn, s.pri)} href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" onClick={told}>Open WhatsApp</a>
      </>}
    </>}>
      <div className={s.main}>
        {err && <div role="alert" className={s.err}>{err}</div>}
        {sent === null ? <>
          <p style={{ margin: 0 }}>{again ? 'The client sees only what is new or still open. What they approved stays approved.' : 'The client gets one page with every picture, and approves by tapping. No login is needed.'}</p>
          {c.noneYet.length > 0 && <div className={s.say}>{many(c.noneYet.length, 'product')} still {c.noneYet.length === 1 ? 'has' : 'have'} nothing chosen: {c.noneYet.slice(0, 4).map(p => p.name).join(', ')}{c.noneYet.length > 4 ? '…' : ''}. You can send the rest now.</div>}
          {offered.length > 0 && <div className={s.pad}><b>Does the price or the delivery change?</b><span className={cx(s.mut, s.small)}>The client reads this before approving. A new price still needs a revised PI.</span>
            {offered.map(i => { const t = terms[i.id], set = (v: string) => setTerms(x => ({ ...x, [i.id]: v })), name = `${where(read.products.find(p => p.seq === i.item_sequence)?.name, i.part)}: ${optionNames(i)}`; return (
              <div key={i.id} role="group" aria-label={name} className={s.termsRow}><span className={s.grow}>{name}</span>
                <button type="button" aria-pressed={t === SAME} className={cx(s.btn, t === SAME && s.on)} onClick={() => set(SAME)}>No change</button>
                <button type="button" aria-pressed={t !== undefined && t !== SAME} className={cx(s.btn, t !== undefined && t !== SAME && s.on)} onClick={() => set('')}>It changes</button>
                {t !== undefined && t !== SAME && <input className={s.in} maxLength={400} aria-label={`What changes for ${name}`} placeholder="For example: ₹800 more per piece, 5 days later" value={t} onChange={e => set(e.target.value)} />}</div>) })}</div>}
          <label className={s.field} style={{ maxWidth: 240 }}>Ask for an answer by<input className={s.in} type="date" min={istToday()} value={replyBy} onChange={e => setReplyBy(e.target.value)} /></label>
        </> : <>
          <label className={s.field}>The message<textarea className={s.in} rows={11} readOnly value={text} /></label>
          <p className={cx(s.mut, s.small)} style={{ margin: 0 }}>Choose the client’s chat in WhatsApp and press send. Anyone with this link can answer, so send it only to the person who decides.</p>
        </>}
      </div>
    </Dialog>
  )
}

export function RecordDialog({ submissionId, read, urls, onChanged, onClose }: {
  submissionId: string; read: FinishRead; urls: Readonly<Record<string, string>>; onChanged: () => Promise<unknown>; onClose: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const open = read.items.filter(i => ['ready', 'with_client', 'change', 'sample'].includes(i.state) && !i.options.some(o => ['custom', 'client'].includes(o.source) && !o.ops_ok))
  const [picks, setPicks] = useState<Record<string, number>>({})
  const [name, setName] = useState(read.order.client ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const n = Object.keys(picks).length
  const save = async () => {
    setBusy(true); setErr('')
    try { await recordApproval(supabase, submissionId, picks, name.trim(), await storeFinishFile(submissionId, 'proof', file!, true)); await onChanged(); onClose() }
    catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.'); setBusy(false) }
  }
  const set = (id: string, v: number | null) => setPicks(p => { const q = { ...p }; if (v === null) delete q[id]; else q[id] = v; return q })
  return (
    <Dialog narrow title="The client approved another way" sub="On a signed PDF, by WhatsApp or by email. The proof is kept with the order." busy={busy} onClose={onClose} foot={<>
      <span className={s.grow} />{err && <span role="alert" className={s.err}>{err}</span>}
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !n || !name.trim() || !file} onClick={() => void save()}>{busy ? 'Saving…' : `Record ${many(n, 'approval')}`}</button></>}>
      <div className={s.main}>
        {open.length === 0 ? <p style={{ margin: 0 }}>Nothing is waiting for the client’s approval.</p> : <>
          <button type="button" className={s.link} style={{ alignSelf: 'flex-start' }} onClick={() => setPicks(n ? {} : Object.fromEntries(open.filter(i => i.options.length === 1).map(i => [i.id, 0])))}>{n ? 'Clear' : 'Tick all'}</button>
          {open.map(i => (
            <div key={i.id} className={s.bar} style={{ flexWrap: 'nowrap' }}>
              <Shade small option={i.options[picks[i.id] ?? 0]} urls={urls} />
              <div className={s.grow} style={{ minWidth: 0 }}>
                <label className={s.check}>{i.options.length === 1 && <input type="checkbox" checked={picks[i.id] === 0} onChange={e => set(i.id, e.target.checked ? 0 : null)} />}
                  <span><b>{where(read.products.find(p => p.seq === i.item_sequence)?.name, i.part)}</b> · {MATERIAL_LABEL[i.material]}<br />{optionNames({ options: i.options, picked: null })}</span></label>
                {i.options.length > 1 && <div className={s.bar}>{i.options.map((o, k) => <button key={k} type="button" aria-pressed={picks[i.id] === k} className={cx(s.btn, picks[i.id] === k && s.on)} onClick={() => set(i.id, picks[i.id] === k ? null : k)}>{LETTERS[k]} {o.name}</button>)}</div>}
              </div>
            </div>
          ))}
          <label className={s.field}>Who approved<input className={s.in} maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
          <label className={s.field}>The proof: signed PDF, or a photo of the message<input className={s.in} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
        </>}
      </div>
    </Dialog>
  )
}

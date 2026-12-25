'use client'

// Small shared pieces of the finish approvals: the dialog, a shade's picture, its card and the "say why" box.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, X } from 'lucide-react'
import { FOCUSABLE_SELECTOR, resolveTrapTarget } from '@/lib/ui/modalDismissal'
import { LETTERS, MATERIAL_LABEL, optionCodes, optionFinish, optionNames, shownOption, stateText, turnOf, type FinishItem, type FinishOption, type Material } from '@/lib/orders/finishApprovals'
import s from './finishes.module.css'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Escape and the ✕ close it, a click beside it does not (BOE form rule). Only the top one listens. */
export function Dialog({ title, sub, narrow = false, busy = false, onClose, children, foot }: {
  title: string; sub?: ReactNode; narrow?: boolean; busy?: boolean; onClose: () => void; children: ReactNode; foot?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    return () => { document.body.style.overflow = overflow; before?.focus?.() }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('[role="dialog"]')
      const root = ref.current
      if (!root || all[all.length - 1] !== root) return
      if (e.key === 'Escape' && !busy) { onClose(); return }
      if (e.key !== 'Tab') return
      const f = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(x => x.offsetParent !== null)
      const t = resolveTrapTarget({ count: f.length, activeIndex: f.indexOf(document.activeElement as HTMLElement), shiftKey: e.shiftKey })
      if (t === null) return
      e.preventDefault()
      if (t === 'block') root.focus(); else f[t === 'first' ? 0 : f.length - 1]?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])
  return createPortal(
    <div className={s.shade}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} className={cx(s.dialog, narrow && s.narrow)}>
        <div className={s.head}>
          <div className={s.grow} style={{ minWidth: 0 }}><h2 id={id}>{title}</h2>{sub && <div className={cx(s.mut, s.small)}>{sub}</div>}</div>
          <button type="button" className={s.btn} aria-label="Close" onClick={onClose} disabled={busy}><X size={18} aria-hidden /></button>
        </div>
        {children}
        {foot && <div className={s.foot}>{foot}</div>}
      </div>
    </div>, document.body)
}

export function Shade({ option, urls, small = false }: { option: FinishOption | undefined | null; urls: Readonly<Record<string, string>>; small?: boolean }) {
  const url = option?.image_path ? urls[option.image_path] : undefined
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className={cx(s.pic, small && s.pic56)} src={url} alt={option!.name} loading="lazy" />
    : <span className={cx(s.pic, small && s.pic56)}>{option ? 'No photo' : 'Not chosen'}</span>
}

export const matClass = (m: Material) => cx(s.mat, s[`m_${m}`])

/** One finish: picture, material and part, name, code, whose turn. */
export function FinishCard({ item, urls, onOpen, children }: { item: FinishItem; urls: Readonly<Record<string, string>>; onOpen?: () => void; children?: ReactNode }) {
  const turn = turnOf(item)
  return (
    <article className={cx(s.card, turn === 'sales' && s.mine)}>
      <Shade option={shownOption(item)} urls={urls} />
      <div className={s.cardText}>
        <div><span className={matClass(item.material)}>{MATERIAL_LABEL[item.material]}</span> · {item.part}</div>
        <div className={s.name}>{optionNames(item)}</div>
        {optionCodes(item) && <div>Code <span className={s.code}>{optionCodes(item)}</span></div>}
        {optionFinish(item) && <div className={s.mut}>{optionFinish(item)}</div>}
        <span className={cx(s.pill, s[`p_${turn}`])}>{turn === 'sales' ? 'Sales: ' : ''}{turn === 'sales' ? stateText(item)[0].toLowerCase() + stateText(item).slice(1) : stateText(item)}</span>
        {(onOpen || children) && <div className={s.bar} style={{ gap: 12 }}>
          {onOpen && <button type="button" className={s.link} onClick={onOpen} aria-label={`${turn === 'done' ? 'Details of' : 'Choose'} ${MATERIAL_LABEL[item.material]}, ${item.part}`}>{turn === 'done' ? 'Details' : item.options.length ? 'Change' : 'Choose'}</button>}
          {children}
        </div>}
      </div>
    </article>
  )
}

/** Asks for a few words before something happens. */
export function SayDialog({ title, label, chips = [], action, onSubmit, onClose }: {
  title: string; label: string; chips?: readonly string[]; action: string; onSubmit: (note: string) => Promise<void>; onClose: () => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    try { await onSubmit(note.trim()); onClose() } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work. Please try again.'); setBusy(false) }
  }
  return (
    <Dialog narrow title={title} onClose={onClose} busy={busy} foot={<>
      <span className={s.grow} /><button type="button" className={s.btn} onClick={onClose} disabled={busy}>Cancel</button>
      <button type="button" className={cx(s.btn, s.pri)} disabled={busy || !note.trim()} onClick={() => void go()}>{busy ? 'Saving…' : action}</button></>}>
      <div className={s.main}>
        {err && <div role="alert" className={s.err}>{err}</div>}
        {chips.length > 0 && <div className={s.bar}>{chips.map(c => <button key={c} type="button" className={cx(s.btn, note.startsWith(c) && s.on)} onClick={() => setNote(c)}>{c}</button>)}</div>}
        <label className={s.field}>{label}<textarea className={s.in} rows={3} maxLength={400} value={note} onChange={e => setNote(e.target.value)} /></label>
      </div>
    </Dialog>
  )
}

export function TickBadge() { return <span className={s.swTick}><Check size={16} strokeWidth={3} aria-hidden /></span> }
export const letterOf = (n: number, of: number) => (of > 1 ? `Option ${LETTERS[n]}` : null)

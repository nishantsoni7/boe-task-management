'use client'

import { useState } from 'react'
import { Check, ChevronDown, CircleHelp, Copy, Sparkles } from 'lucide-react'
import { type LeadRead, scoreLead } from '@/lib/salesLeads/score'
import s from './leadRead.module.css'

const WORD = { strong: 'Strong lead', good: 'Good lead', small: 'Small lead' } as const

/** The score in a chip, for lists. */
export function ScoreChip({ read }: { read: LeadRead | null | undefined }) {
  if (!read) return null
  const r = scoreLead(read)
  if (r.kind === 'not_buyer') return <span className={`${s.chip} ${s.small}`}>Not a buyer</span>
  if (r.kind === 'ask') return <span className={`${s.chip} ${s.ask}`}><CircleHelp aria-hidden="true" />Ask first</span>
  return <span className={`${s.chip} ${s[r.tone]}`} title={WORD[r.tone]}><b>{r.score}</b>/10</span>
}

/** The same words as the chip, for a card whose label a screen reader hears instead of its contents. */
export function scoreWords(read: LeadRead | null | undefined): string {
  if (!read) return ''
  const r = scoreLead(read)
  return r.kind === 'score' ? `score ${r.score} out of 10` : r.kind === 'ask' ? 'ask first, no score yet' : 'not a buyer'
}

export function AiTag() {
  return <span className={s.ai} title="Filled in by AI from the enquiry. Edit details to change it."><Sparkles aria-hidden="true" />AI</span>
}

/** What the client wants in two lines, the score with its reasons, and what to ask next. */
export function LeadReadCard({ read }: { read: LeadRead }) {
  const r = scoreLead(read)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const ask = r.kind === 'not_buyer' ? [] : r.ask
  async function copy() {
    try {
      await navigator.clipboard.writeText(ask.map((q, i) => `${i + 1}. ${q}`).join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* The questions are on the screen to select. */ }
  }
  return (
    <section className={s.card} aria-label="What the client wants">
      <div className={s.top}>
        <div className={s.words}>
          <div className={s.eyebrow}>What the client wants <AiTag /></div>
          <p>{read.summary}</p>
        </div>
        {r.kind === 'score' && <div className={`${s.score} ${s[r.tone]}`}><span><b>{r.score}</b>/10</span><small>{WORD[r.tone]}</small></div>}
        {r.kind === 'ask' && <div className={`${s.score} ${s.ask}`}><CircleHelp aria-hidden="true" /><small>Ask first</small></div>}
        {r.kind === 'not_buyer' && <div className={`${s.score} ${s.small}`}><small>Not a buyer</small></div>}
      </div>
      {ask.length > 0 && (
        <div className={s.next}>
          <div className={s.nextHead}>
            <b>{r.kind === 'ask' ? 'Ask these to get a score' : 'Still to ask'}</b>
            <button type="button" className={s.link} onClick={() => void copy()}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <ul>{ask.map(q => <li key={q}>{q}</li>)}</ul>
        </div>
      )}
      {r.kind === 'score' && (
        <div>
          <button type="button" className={s.link} aria-expanded={open} onClick={() => setOpen(!open)}>Why {r.score} out of 10<ChevronDown aria-hidden="true" /></button>
          {open && (
            <ul className={s.parts}>
              {r.parts.map(p => <li key={p.label} data-zero={p.points === 0 ? '1' : undefined}><span>{p.label}{p.note && <small>{p.note}</small>}</span><b>{p.points ? `+${p.points}` : '0'}</b></li>)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

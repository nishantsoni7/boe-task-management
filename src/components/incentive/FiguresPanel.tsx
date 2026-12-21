'use client'

// The owner's "Adjust figures" panel on a structure page. Closed by default, never printed. Every box is one figure in
// the unit he thinks in (lakh, rupees, percent); a box that does not make sense shows why and is not applied, so the
// page always shows a set that works. The page recalculates as he types. "Reset to saved" puts the saved set back;
// "Save as the new standard" stores the set so the page reopens with it. No figure lives here: the boxes are built
// from the rule set and filled from the set in use.

import { useEffect, useMemo, useRef, useState } from 'react'
import { fieldList, fieldText, figuresProblem, typedNumber, type Field, type Figures } from '@/lib/incentive/senior/figures'
import type { SeniorRules } from '@/lib/incentive/senior/rules'
import p from './ownerPage.module.css'

const UNIT = { lakh: 'lakh', rupees: 'rupees', percent: '%' } as const

export function istTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function FiguresPanel({ rules, draft, onDraft, adjusted, savedAt, note, saving, message, onReset, onSave, onClose }: {
  rules: SeniorRules
  draft: Figures
  onDraft: (f: Figures) => void
  adjusted: boolean
  savedAt: string | null
  note: string | null
  saving: boolean
  message: { ok: boolean; text: string } | null
  onReset: () => void
  onSave: () => void
  onClose: () => void
}) {
  const fields = useMemo(() => fieldList(rules), [rules])
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(f => [f.id, fieldText(f.get(draft))])))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const head = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    head.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const change = (field: Field, text: string) => {
    setTexts(t => ({ ...t, [field.id]: text }))
    const v = typedNumber(text)
    const problem = v === null ? 'Enter a number, 0 or more.' : figuresProblem(field.set(draft, v), rules)
    setErrors(e => {
      const next = { ...e }
      if (problem) next[field.id] = problem
      else delete next[field.id]
      return next
    })
    if (v !== null && !problem) onDraft(field.set(draft, v))
  }

  const groups = [...new Set(fields.map(f => f.group))]
  const bad = Object.keys(errors).length > 0
  return (
    <aside className={`${p.drawer} ${p.noPrint}`} aria-labelledby="adjust-figures-title">
      <div className={p.drawerHead}>
        <div>
          <h2 id="adjust-figures-title" ref={head} tabIndex={-1}>Adjust figures</h2>
          <p>Only you see this. The page follows as you type.</p>
        </div>
        <button type="button" className={p.drawerClose} onClick={onClose} aria-label="Close the figures panel">×</button>
      </div>
      <div className={p.drawerStatus} role="status">
        {savedAt ? <span>Saved figures: {istTime(savedAt)}</span> : <span>The page&apos;s original figures (nothing saved yet)</span>}
        {adjusted && <span className={p.chipAdj}>Adjusted, not saved</span>}
      </div>
      <div className={p.drawerBody}>
        {note && <p className={`${p.drawerMsg} ${p.msgBad}`}>{note}</p>}
        {groups.map(g => (
          <div key={g} className={p.group}>
            <h3>{g}</h3>
            {fields.filter(f => f.group === g).map(f => {
              const err = errors[f.id]
              return (
                <div key={f.id} className={p.field}>
                  <label htmlFor={`fig-${f.id}`} className={p.fieldLabel}>{f.label}</label>
                  <span className={p.fieldBox}>
                    <input
                      id={`fig-${f.id}`}
                      className={`${p.fieldInput} ${err ? p.fieldBad : ''}`}
                      inputMode="decimal"
                      autoComplete="off"
                      value={texts[f.id] ?? ''}
                      aria-invalid={err ? true : undefined}
                      aria-describedby={err ? `fig-${f.id}-err` : undefined}
                      onChange={e => change(f, e.target.value)}
                    />
                    <span className={p.fieldUnit}>{UNIT[f.unit]}</span>
                  </span>
                  {f.hint && <span className={p.fieldHint}>{f.hint}</span>}
                  {err && <span id={`fig-${f.id}-err`} className={p.fieldErr}>{err}</span>}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className={p.drawerFoot}>
        <button type="button" className={p.btn} onClick={onReset} disabled={!adjusted && !bad}>Reset to saved</button>
        <button type="button" className={`${p.btn} ${p.btnPrimary}`} onClick={onSave} disabled={!adjusted || bad || saving}>{saving ? 'Saving…' : 'Save as the new standard'}</button>
        {message && <p className={`${p.drawerMsg} ${message.ok ? p.msgOk : p.msgBad}`} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
      </div>
    </aside>
  )
}

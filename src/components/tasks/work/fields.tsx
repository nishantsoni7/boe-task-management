'use client'

// The small choices on the task screen. Native controls, drawn to match: they work from the keyboard and on a phone as they are.

import { ChevronDown, Flag, X } from 'lucide-react'
import { dayLabel } from '@/lib/tasks/work/workList'
import s from './work.module.css'

/** Red, amber or an empty grey flag. The word is there for the pointer and for a screen reader. */
export function PriorityFlag({ priority }: { priority: 'high' | 'medium' | 'low' }) {
  const name = `${priority[0].toUpperCase()}${priority.slice(1)} priority`
  return <span className={s.flag} data-priority={priority} role="img" aria-label={name} title={name}><Flag aria-hidden="true" /></span>
}

type Option = readonly [value: string, label: string]

export function SelectField({ id, label, value, options, onChange, disabled }: {
  id?: string; label: string; value: string; options: readonly Option[]; onChange: (value: string) => void; disabled?: boolean
}) {
  return (
    <select id={id} className={`${s.field} ${s.select}`} aria-label={label} title={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  )
}

/**
 * Says "Today" or "12 Jan" and opens the calendar. The date is picked, never typed: half a typed date is already a valid,
 * wrong one.
 */
export function DateField({ label, value, today, onChange, disabled, empty = 'No date' }: {
  label: string; value: string; today: string; /** What it says while no day is chosen. */ empty?: string; onChange: (day: string) => void; disabled?: boolean
}) {
  const openCalendar = (input: HTMLInputElement) => { try { input.showPicker?.() } catch { /* already open, or not allowed here */ } }
  return (
    <label className={`${s.field} ${s.date}`} title={label}>
      <span aria-hidden="true">{value ? dayLabel(value, today) : empty}</span><ChevronDown aria-hidden="true" />
      <input type="date" aria-label={`${label}: ${dayLabel(value || null, today)}`} value={value} min={today} disabled={disabled}
        onClick={e => openCalendar(e.currentTarget)}
        onKeyDown={e => {
          if (e.key === 'Tab' || e.key === 'Escape') return
          e.preventDefault()
          if (['Enter', ' ', 'ArrowDown'].includes(e.key)) openCalendar(e.currentTarget)
        }}
        onChange={e => onChange(e.target.value)} />
    </label>
  )
}

/** A file waiting to be sent. */
export function Chip({ name, state, onRemove, onRetry }: { name: string; state?: string; onRemove: () => void; onRetry?: () => void }) {
  return (
    <span className={s.chip}>
      <span title={name}>{name}</span>
      {onRetry ? <button type="button" className={s.retry} onClick={onRetry}>Try again</button> : state && <small>{state}</small>}
      <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><X aria-hidden="true" /></button>
    </span>
  )
}

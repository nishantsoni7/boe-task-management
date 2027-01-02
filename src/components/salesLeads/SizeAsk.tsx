'use client'

import { type RefObject } from 'react'
import { SIZE_UNITS, type SizeUnit } from '@/lib/salesLeads/score'
import s from './sizeAsk.module.css'

/** What the salesperson answered: a number and what it counts, or that the client does not know yet. */
export type SizeAnswer = { n: string; unit: SizeUnit; unknown: boolean }

/** "How big is the project?", asked in the update box while a lead has no size. One tap is enough when the client does not know. */
export function SizeAsk({ value, found, missing, inputRef, onChange }: {
  value: SizeAnswer; found: boolean; missing: boolean; inputRef: RefObject<HTMLInputElement | null>; onChange: (v: SizeAnswer) => void
}) {
  return (
    <div className={s.ask} role="group" aria-label="How big is the project?" data-missing={missing ? '1' : undefined}>
      <div className={s.q}><b>How big is the project?</b><span>{found ? 'Taken from your update. Change it if it is wrong.' : 'It gives the lead its score.'}</span></div>
      <div className={s.row}>
        <input
          ref={inputRef} className={s.n} inputMode="numeric" maxLength={5} placeholder="e.g. 60" aria-label="Number" aria-invalid={missing}
          aria-describedby={missing ? 'size-missing' : undefined}
          value={value.n} onChange={e => onChange({ ...value, n: e.target.value.replace(/\D/g, ''), unknown: false })}
        />
        <div className={s.units} role="group" aria-label="Counted in">
          {SIZE_UNITS.map(u => (
            <button key={u} type="button" aria-pressed={!value.unknown && value.unit === u} onClick={() => onChange({ ...value, unit: u, unknown: false })}>{u[0].toUpperCase() + u.slice(1)}</button>
          ))}
        </div>
        <button type="button" className={s.unknown} aria-pressed={value.unknown} onClick={() => onChange({ ...value, n: '', unknown: !value.unknown })}>Not known yet</button>
      </div>
      {missing && <p id="size-missing" className={s.err} role="alert">Write the number, or press “Not known yet”. Then post the update.</p>}
    </div>
  )
}

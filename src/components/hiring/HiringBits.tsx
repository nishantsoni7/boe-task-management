'use client'

import type { Department, Role } from '@/lib/hiring/constants'
import { Chips } from '@/components/vendors/VendorBits'
import h from './hiring.module.css'

// Small shared pieces of the Hiring screens.

/** '25000' -> 'Rs 25,000 a month'. */
export const rupeesMonth = (n: number | null | undefined) =>
  n === null || n === undefined ? null : `Rs ${n.toLocaleString('en-IN')} a month`

export const years = (n: number | null | undefined) =>
  n === null || n === undefined ? null : n === 0 ? 'Fresher' : `${n} yr${n === 1 ? '' : 's'}`

export function Stars({ value }: { value: number | null }) {
  if (!value) return null
  return (
    <span className={h.stars} aria-label={`Rated ${value} of 5`}>
      {'★'.repeat(value)}<span className={h.starsOff}>{'★'.repeat(5 - value)}</span>
    </span>
  )
}

/** Five stars; tapping the chosen one again clears it. */
export function RatingInput({ value, onChange }: { value: number | null; onChange: (next: number | null) => void }) {
  return (
    <span className={h.rate} role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`}
                className={`${h.rateBtn}${value !== null && n <= value ? ` ${h.rateOn}` : ''}`}
                onClick={() => onChange(value === n ? null : n)}>★</button>
      ))}
    </span>
  )
}

/**
 * Roles grouped under their department. A switched-off role is shown only on a person who already has it, so an old
 * choice is never silently dropped by an edit.
 */
export function RolePicker({ departments, roles, value, onChange }: {
  departments: Department[]
  roles: Role[]
  value: string[]
  onChange: (next: string[]) => void
}) {
  return (
    <div className={h.rolePicker}>
      {departments.map(d => {
        const options = roles
          .filter(r => r.department_id === d.id && (r.is_active && d.is_active || value.includes(r.id)))
          .map(r => ({ value: r.id, label: r.name }))
        if (options.length === 0) return null
        return (
          <div key={d.id} className={h.roleDept}>
            <span className={h.roleDeptName}>{d.name}</span>
            <Chips multiple label={d.name} options={options} value={value.filter(id => options.some(o => o.value === id))}
                   onChange={next => onChange([...value.filter(id => !options.some(o => o.value === id)), ...(next as string[])])} />
          </div>
        )
      })}
    </div>
  )
}

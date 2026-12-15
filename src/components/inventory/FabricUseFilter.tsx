import type { UseFilterValue } from '@/lib/inventory/fabrics'
import s from './inventory.module.css'

/** All / Indoor / Outdoor (owner, 15 Dec 2026): the Fabric Library and the quotation picker. */
export function UseFilter({ value, onChange }: { value: UseFilterValue; onChange: (v: UseFilterValue) => void }) {
  return (
    <div className={s.seg} role="group" aria-label="Indoor or outdoor" style={{ maxWidth: 360 }}>
      {(['all', 'indoor', 'outdoor'] as const).map(v => (
        <button key={v} type="button" className={`${s.segBtn}${value === v ? ` ${s.segOn}` : ''}`} aria-pressed={value === v} onClick={() => onChange(v)}>
          {v === 'all' ? 'All' : v === 'indoor' ? 'Indoor' : 'Outdoor'}
        </button>
      ))}
    </div>
  )
}

'use client'

import { FilterChip } from '@/app/finance/components/FinanceListParts'
import type { PodPerson } from '@/lib/orders/orderPod'

/** A senior's "whose" filter over a list row security already widened to their pod. Draws nothing without juniors. */
export function PodFilter({ viewerId, juniors, value, onChange }: {
  viewerId: string
  juniors: PodPerson[]
  /** '' = the whole pod. */
  value: string
  onChange: (next: string) => void
}) {
  if (juniors.length === 0) return null
  const label = value === '' ? 'Whole pod' : value === viewerId ? 'Mine' : juniors.find(j => j.id === value)?.name ?? 'Whole pod'
  return (
    <FilterChip icon="person" label={label} isSet={value !== ''}>
      <select className="boe-input" aria-label="Filter by person in your pod" value={value} onChange={e => onChange(e.target.value)}>
        <option value="">Whole pod</option>
        <option value={viewerId}>Mine</option>
        {juniors.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}
      </select>
    </FilterChip>
  )
}

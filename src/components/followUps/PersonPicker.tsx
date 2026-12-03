'use client'

import type { FollowUpPerson } from '@/lib/followUps/followUps'
import type { PersonChoice } from '@/lib/followUps/followUpsData'
import type { TaskPerson } from '@/lib/tasks/taskPeople'
import styles from './followUps.module.css'

export type PickerValue = { key: string; name: string }   // key: p:<boxId> | u:<userId> | new
export const EMPTY_PICK: PickerValue = { key: '', name: '' }

export function toChoice(value: PickerValue, team: TaskPerson[]): PersonChoice | null {
  const id = value.key.slice(2)
  if (value.key.startsWith('p:')) return { personId: id }
  if (value.key.startsWith('u:')) {
    const person = team.find(p => p.id === id)
    return person ? { userId: id, name: person.full_name } : null
  }
  return value.key === 'new' && value.name.trim() ? { name: value.name } : null
}

export function PersonPicker({ value, onChange, people, team }: {
  value: PickerValue; onChange: (v: PickerValue) => void; people: FollowUpPerson[]; team: TaskPerson[]
}) {
  const taken = new Set(people.map(p => p.user_id))
  return (
    <>
      <select className={styles.select} aria-label="With whom" value={value.key} onChange={e => onChange({ key: e.target.value, name: '' })}>
        <option value="">With whom?</option>
        {people.length > 0 && (
          <optgroup label="Your list">
            {[...people].sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}
          </optgroup>
        )}
        <optgroup label="Team">
          {team.filter(p => !taken.has(p.id)).map(p => <option key={p.id} value={`u:${p.id}`}>{p.full_name}</option>)}
        </optgroup>
        <option value="new">+ Someone else…</option>
      </select>
      {value.key === 'new' && (
        <input className={styles.field} aria-label="Name of the person" placeholder="Name · Department" maxLength={80} autoFocus
          value={value.name} onChange={e => onChange({ key: 'new', name: e.target.value })} />
      )}
    </>
  )
}

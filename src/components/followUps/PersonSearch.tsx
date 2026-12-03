'use client'

// Type two letters, press Enter. Replaces the long name list (owner, 3 Dec 2026).
import { useEffect, useRef, useState } from 'react'
import { matchPeople, type FollowUpPerson, type PersonChoiceRow } from '@/lib/followUps/followUps'
import type { PersonChoice } from '@/lib/followUps/followUpsData'
import type { TaskPerson } from '@/lib/tasks/taskPeople'
import { initials, tintOf } from './look'
import styles from './followUps.module.css'

export const choiceOf = (row: PersonChoiceRow): PersonChoice =>
  row.boxId ? { personId: row.boxId } : row.userId ? { userId: row.userId, name: row.name } : { name: row.name }

export function PersonSearch({ people, team, exclude, onPick }: {
  people: FollowUpPerson[]; team: TaskPerson[]
  /** A box that cannot be chosen: the one a point is moving out of. */
  exclude?: string
  onPick: (row: PersonChoiceRow) => void
}) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const rows = matchPeople(query, people, team).filter(r => !exclude || r.boxId !== exclude)
  const selected = Math.min(at, rows.length - 1)

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])

  return (
    <>
      <input className={styles.search} autoFocus aria-label="Name" placeholder="Type a name…" maxLength={80} autoComplete="off"
        value={query} onChange={e => { setQuery(e.target.value); setAt(0) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (rows.length) setAt((selected + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            if (rows[selected]) onPick(rows[selected])
          }
        }} />
      <div className={styles.results} ref={list} role="listbox" aria-label="People">
        {rows.map((row, i) => (
          <button key={row.boxId ?? row.key} type="button" role="option" aria-selected={i === selected}
            style={tintOf(row.key === 'new' ? row.name : row.key)} onClick={() => onPick(row)}>
            <span className={styles.avatar}>{initials(row.name)}</span>
            {row.name}
            {row.isNew && <i>new name</i>}
            {row.boxId && <i>on your board</i>}
          </button>
        ))}
        {!rows.length && <p>Type a name.</p>}
      </div>
    </>
  )
}

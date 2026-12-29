'use client'

import { useState } from 'react'
import { CATEGORIES, CLIENT_ALLOWS } from '@/lib/portfolio/portfolio'
import { updateProjects, useRefresh, type Supabase } from './data'
import styles from './portfolio.module.css'

const YES_NO = [['true', 'Yes'], ['false', 'No']] as const
// What can be set on many at once. A list of choices, or null for a typed value.
const FIELDS = {
  city: ['City', null],
  category: ['Category', CATEGORIES],
  year: ['Year', null],
  client_allows: ['Client permission', CLIENT_ALLOWS],
  showcase: ['Important', YES_NO],
  on_website: ['Added to website', YES_NO],
} as const
type Field = keyof typeof FIELDS

export function BulkBar({ supabase, ids, shown, removed, onAll, onClear, onDone }: {
  supabase: Supabase
  ids: string[]
  shown: number
  removed: boolean
  onAll: () => void
  onClear: () => void
  onDone: () => void
}) {
  const [field, setField] = useState<Field>('city')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const refresh = useRefresh()
  const [label, choices] = FIELDS[field]
  const count = `${ids.length} project${ids.length === 1 ? '' : 's'}`

  async function change(patch: Record<string, unknown>, question: string) {
    if (!window.confirm(question)) return
    setBusy(true)
    setError('')
    try {
      await updateProjects(supabase, ids, patch)
      onClear()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    }
    await refresh()
    setBusy(false)
  }

  function apply() {
    const next = value.trim()
    if (field === 'year' && !/^20\d\d$|^2100$/.test(next)) { setError('Enter a year, for example 2025.'); return }
    change(
      { [field]: field === 'year' ? Number(next) : choices === YES_NO ? next === 'true' : next },
      `Set ${label.toLowerCase()} on ${count}?`,
    )
  }

  return (
    <div className={styles.bulk} role="toolbar" aria-label="Change selected projects">
      <strong>{ids.length} selected</strong>
      <button className="boe-btn boe-btn-secondary" onClick={onAll}>Select all {shown}</button>
      {removed ? (
        <button className="boe-btn boe-btn-primary" disabled={busy || !ids.length}
          onClick={() => change({ removed_at: null }, `Restore ${count}?`)}>Restore</button>
      ) : (
        <>
          <select className="boe-input" aria-label="What to change" value={field}
            onChange={e => { setField(e.target.value as Field); setValue(''); setError('') }}>
            {Object.entries(FIELDS).map(([k, [v]]) => <option key={k} value={k}>Set {v.toLowerCase()}</option>)}
          </select>
          {choices
            ? <select className="boe-input" aria-label={label} value={value} onChange={e => setValue(e.target.value)}>
                <option value="">Choose…</option>
                {choices.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            : <input className="boe-input" aria-label={label} placeholder={label} maxLength={80} value={value}
                onChange={e => setValue(e.target.value)} />}
          <button className="boe-btn boe-btn-primary" disabled={busy || !ids.length || !value.trim()} onClick={apply}>Apply</button>
          <button className="boe-btn boe-btn-secondary" disabled={busy || !ids.length}
            onClick={() => change({ removed_at: new Date().toISOString() }, `Remove ${count} from the portfolio? You can restore them from "Show removed".`)}>
            Remove
          </button>
        </>
      )}
      <button className="boe-btn boe-btn-text" onClick={onDone}>Done</button>
      {error && <span className={styles.error} role="alert">{error}</span>}
    </div>
  )
}

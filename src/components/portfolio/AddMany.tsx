'use client'

import { useState } from 'react'
import { parseNames, type Project } from '@/lib/portfolio/portfolio'
import { useRefresh, type Supabase } from './data'
import styles from './portfolio.module.css'

/** Paste a list and get one project per line. Photos and details are added afterwards. */
export function AddMany({ supabase, existing, onClose }: { supabase: Supabase; existing: Project[]; onClose: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const refresh = useRefresh()
  const { rows, skipped } = parseNames(text, existing)

  async function save() {
    setBusy(true)
    setMessage('')
    const { error } = await supabase.from('portfolio_projects').insert(rows)
    if (error) setMessage(error.message)
    else {
      setText('')
      setMessage(`Added ${rows.length} projects.`)
      await refresh()
    }
    setBusy(false)
  }

  return (
    <div className={styles.form}>
      <div className={styles.heading}>Add many projects</div>
      <label>One project per line: name, then a comma and the city if you know it
        <textarea className="boe-input" rows={10} value={text} placeholder={'Cafe Nirvana\nSoy Soi, Chennai'}
          onChange={e => { setText(e.target.value); setMessage('') }} />
      </label>
      <div className={styles.meta} role="status">
        {message || `${rows.length} to add${skipped ? `, ${skipped} skipped (already there)` : ''}`}
      </div>
      <div className={styles.actions}>
        <button type="button" className="boe-btn boe-btn-secondary" onClick={onClose}>Close</button>
        <button type="button" className="boe-btn boe-btn-primary" disabled={busy || !rows.length} onClick={save}>
          {busy ? 'Adding…' : `Add ${rows.length || ''}`}
        </button>
      </div>
    </div>
  )
}

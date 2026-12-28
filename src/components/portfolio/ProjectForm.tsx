'use client'

import { useState } from 'react'
import { CATEGORIES, CLIENT_ALLOWS, toRow, type Project } from '@/lib/portfolio/portfolio'
import styles from './portfolio.module.css'

type Props = {
  project?: Project
  submitLabel: string
  onSave: (row: ReturnType<typeof toRow>) => Promise<void>
  onCancel?: () => void
}

/** Add and change use one form. Only the name is required: old projects are often only a name. */
export default function ProjectForm({ project, submitLabel, onSave, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const row = toRow(new FormData(form))
    if (!row.name) { setError('Enter the project name.'); return }
    setBusy(true)
    setError('')
    try {
      await onSave(row)
      if (!project) form.reset()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <label>Project name<input className="boe-input" name="name" maxLength={160} required defaultValue={project?.name} /></label>
      <label>City<input className="boe-input" name="city" maxLength={80} defaultValue={project?.city ?? ''} /></label>
      <label>Category
        <select className="boe-input" name="category" defaultValue={project?.category ?? ''}>
          <option value="">Not filled</option>
          {CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label>Year<input className="boe-input" name="year" type="number" min={2000} max={2100} defaultValue={project?.year ?? ''} /></label>
      <label>Order number (leave empty if not known)<input className="boe-input" name="order_number" maxLength={40} defaultValue={project?.order_number ?? ''} /></label>
      <label>Client allows us to show it
        <select className="boe-input" name="client_allows" defaultValue={project?.client_allows ?? 'not_asked'}>
          {CLIENT_ALLOWS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className={styles.check}><input type="checkbox" name="showcase" defaultChecked={project?.showcase} /> ★ Important project</label>
      <label className={styles.check}><input type="checkbox" name="on_website" defaultChecked={project?.on_website} /> Added to website</label>
      <label>Notes<textarea className="boe-input" name="notes" maxLength={2000} rows={3} defaultValue={project?.notes ?? ''} /></label>
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.actions}>
        {onCancel && <button type="button" className="boe-btn boe-btn-secondary" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="boe-btn boe-btn-primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  )
}

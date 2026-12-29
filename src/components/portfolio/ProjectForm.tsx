'use client'

import { useState } from 'react'
import { CATEGORIES, CLIENT_ALLOWS, toRow, type Photo, type Project } from '@/lib/portfolio/portfolio'
import { DropZone, Thumb } from './photos'
import styles from './portfolio.module.css'

export type NewPhotos = Record<Photo['kind'], File[]>
const NO_PHOTOS: NewPhotos = { site: [], factory: [] }

type Props = {
  project?: Project
  submitLabel: string
  onSave: (row: ReturnType<typeof toRow>, photos: NewPhotos, another: boolean) => Promise<void>
  onCancel?: () => void
}

/** Add and change use one form. Only the name is required: old projects are often only a name. */
export default function ProjectForm({ project, submitLabel, onSave, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  const [photos, setPhotos] = useState(NO_PHOTOS)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const row = toRow(new FormData(form))
    const another = (e.nativeEvent as SubmitEvent).submitter?.dataset.another === 'yes'
    if (!row.name) { setError('Enter the project name.'); return }
    setBusy(true)
    setError('')
    try {
      await onSave(row, photos, another)
      if (!project) { form.reset(); setPhotos(NO_PHOTOS) }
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
      {!project && ([['site', 'Site photos'], ['factory', 'Factory and product photos']] as const).map(([kind, title]) => (
        <div key={kind}>
          <DropZone className={styles.drop} label={`${title}: drag here or click`} disabled={busy}
            onFiles={files => setPhotos(p => ({ ...p, [kind]: [...p[kind], ...files] }))} />
          {!!photos[kind].length && (
            <div className={styles.thumbs}>
              {photos[kind].map((file, i) => (
                <Thumb key={`${i}-${file.name}`} file={file}
                  onRemove={() => setPhotos(p => ({ ...p, [kind]: p[kind].filter(x => x !== file) }))} />
              ))}
            </div>
          )}
        </div>
      ))}
      {error && <div className={styles.error} role="alert">{error}</div>}
      <div className={styles.actions}>
        {onCancel && <button type="button" className="boe-btn boe-btn-secondary" onClick={onCancel}>Cancel</button>}
        <button type="submit" className="boe-btn boe-btn-primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
        {!project && <button type="submit" data-another="yes" className="boe-btn boe-btn-secondary" disabled={busy}>Save and add another</button>}
      </div>
    </form>
  )
}

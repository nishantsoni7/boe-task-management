'use client'

// Hotel Catalog: start a collection. The edition is asked first (owner, 26 Dec 2026: the Business hotel edition could not be
// found). A Business hotel one takes a bed that is already locked, which is a free copy, or starts from photographs of its own.

import { useState } from 'react'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { EDITION_HINTS, EDITION_LABELS, MAX_NAME, nameProblem, type CatalogCollectionCard, type Edition } from '@/lib/hotelCatalog/catalog'
import { errorOf, type useCatalogSession } from './useCatalogSession'
import styles from './catalog.module.css'

export function NewCollectionModal({ beds, call, onClose, onCreated }: {
  /** The Resort collections whose bed is locked and that have no Business hotel edition yet. */
  beds: CatalogCollectionCard[]
  call: ReturnType<typeof useCatalogSession>['call']
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const [edition, setEdition] = useState<Edition>('resort')
  const [from, setFrom] = useState<'bed' | 'photos'>(beds.length ? 'bed' : 'photos')
  const [bedId, setBedId] = useState('')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const copying = edition === 'business' && from === 'bed'
  const close = () => { if (!saving) onClose() }

  const create = async () => {
    const problem = copying ? (bedId ? null : 'Choose the bed.') : nameProblem(name)
    if (problem) { setError(problem); return }
    setSaving(true); setError(null)
    try {
      const res = await call('/api/image-editor/catalog/collections', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(copying ? { businessOf: bedId } : { name, edition }),
      })
      if (!res) return
      if (res.ok) { onCreated(((await res.json()) as { collection: { id: string } }).collection.id); return }
      setError(await errorOf(res, 'The collection could not be created. Please try again.'))
    } catch {
      setError('The collection could not be created. Check your connection and try again.')
    }
    setSaving(false)
  }

  return (
    <FinanceModal title="New collection" onClose={close} width="620px" closeOnBackdropClick={false}>
      <form className={styles.form} onSubmit={e => { e.preventDefault(); void create() }}>
        <fieldset disabled={saving}>
          <legend>Edition</legend>
          <div className={styles.choices}>
            {(['resort', 'business'] as const).map(e => (
              <label key={e} className={styles.choice}>
                <input type="radio" name="edition" checked={edition === e} onChange={() => { setEdition(e); setError(null) }} />
                <span><b>{EDITION_LABELS[e]}</b><small>{EDITION_HINTS[e]}</small></span>
              </label>
            ))}
          </div>
        </fieldset>

        {edition === 'business' && (
          <fieldset disabled={saving}>
            <legend>Bed</legend>
            <div className={styles.choices}>
              <label className={styles.choice}>
                <input type="radio" name="from" checked={from === 'bed'} disabled={!beds.length} onChange={() => { setFrom('bed'); setError(null) }} />
                <span>
                  <b>Use a locked bed</b>
                  <small>{beds.length ? 'The same bed as a Resort collection. The copy uses no picture credits.' : 'No bed is free: lock the king bed of a Resort collection first.'}</small>
                </span>
              </label>
              <label className={styles.choice}>
                <input type="radio" name="from" checked={from === 'photos'} onChange={() => { setFrom('photos'); setError(null) }} />
                <span><b>New bed from photos</b><small>A bed of its own. You add the photographs on the next page.</small></span>
              </label>
            </div>
          </fieldset>
        )}

        {copying ? (
          <fieldset disabled={saving}>
            <legend>Which bed?</legend>
            <div className={styles.beds}>
              {beds.map(c => (
                <label key={c.id} className={styles.bed}>
                  <input type="radio" name="bed" checked={bedId === c.id} onChange={() => { setBedId(c.id); setError(null) }} />
                  {c.coverUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={c.coverUrl} alt="" loading="lazy" decoding="async" /> : <span className={styles.none}>No picture</span>}
                  <b title={c.name}>{c.name}</b>
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <label>
            <span className="boe-input-label">Collection name</span>
            <input className="boe-input" value={name} maxLength={MAX_NAME} disabled={saving} placeholder="For example: Walnut Room" onChange={e => setName(e.target.value)} />
          </label>
        )}

        {error && <div className="boe-alert-red" role="alert">{error}</div>}
        <div className={styles.actions}>
          <button type="button" className="boe-btn boe-btn-ghost" disabled={saving} onClick={close}>Cancel</button>
          <button type="submit" className="boe-btn boe-btn-primary" disabled={saving || (copying ? !bedId : !name.trim())}>
            {saving ? 'Creating...' : copying ? 'Make the Business hotel edition' : 'Create collection'}
          </button>
        </div>
      </form>
    </FinanceModal>
  )
}

'use client'

// Hotel Catalog: the last question before a collection is deleted for good.

import { useState } from 'react'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import { EDITION_LABELS, HAS_BUSINESS, type CatalogCollectionCard } from '@/lib/hotelCatalog/catalog'
import { colors } from '@/lib/tokens'
import { errorOf, type useCatalogSession } from './useCatalogSession'

export function DeleteCollectionModal({ collection, hasBusiness, call, onClose, onDeleted }: {
  collection: CatalogCollectionCard
  /** A Resort collection whose Business hotel edition is still there: that one goes first. */
  hasBusiness: boolean
  call: ReturnType<typeof useCatalogSession>['call']
  onClose: () => void
  onDeleted: () => void
}) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => { if (!deleting) onClose() }

  const remove = async () => {
    setDeleting(true); setError(null)
    try {
      const res = await call(`/api/image-editor/catalog/collections/${collection.id}`, { method: 'DELETE' })
      if (!res) return
      // 404: somebody else deleted it first, which is what was asked for.
      if (res.ok || res.status === 404) { onDeleted(); return }
      setError(await errorOf(res, 'The collection could not be deleted. Please try again.'))
    } catch {
      setError('The collection could not be deleted. Check your connection and try again.')
    }
    setDeleting(false)
  }

  return (
    <FinanceModal title="Delete collection" onClose={close} width="420px" closeOnBackdropClick={false}>
      <div style={{ fontSize: 14, fontWeight: 600, color: colors.primary, overflowWrap: 'anywhere' }}>
        {collection.name} <span style={{ fontWeight: 400, color: colors.secondary }}>({EDITION_LABELS[collection.edition]} edition)</span>
      </div>
      <div style={{ fontSize: 13, color: colors.secondary, lineHeight: 1.6 }}>
        {hasBusiness
          ? HAS_BUSINESS
          : 'This deletes the bed photographs, every picture, the 4K pictures and the design brief. It cannot be undone. Picture credits already used are not given back.'}
      </div>
      {!hasBusiness && collection.lockedPictureId && (
        <div style={{ fontSize: 13, fontWeight: 600, color: colors.primary }}>The design of this collection is locked.</div>
      )}
      {error && <div className="boe-alert-red" role="alert" style={{ fontSize: 13 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44 }} disabled={deleting} onClick={close}>
          {hasBusiness ? 'Close' : 'Keep it'}
        </button>
        {!hasBusiness && (
          <button type="button" className="boe-btn boe-btn-danger-solid" style={{ minHeight: 44 }} disabled={deleting} onClick={() => void remove()}>
            {deleting ? 'Deleting...' : 'Delete for good'}
          </button>
        )}
      </div>
    </FinanceModal>
  )
}

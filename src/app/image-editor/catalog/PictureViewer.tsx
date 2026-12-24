'use client'

// Hotel Catalog: one picture, large, with the words it was made or changed with (owner, 24 Dec 2026).

import { useEffect, useState } from 'react'
import { FinanceModal } from '@/app/finance/components/FinanceModalShell'
import type { CatalogPicture } from '@/lib/hotelCatalog/catalog'
import { colors } from '@/lib/tokens'
import { errorOf, type useCatalogSession } from './useCatalogSession'

export function PictureViewer({ title, picture, base, call, onClose }: {
  title: string
  picture: CatalogPicture
  /** The collection's own address in the API. */
  base: string
  call: ReturnType<typeof useCatalogSession>['call']
  onClose: () => void
}) {
  // undefined: still loading; null: made before prompts were kept.
  const [prompt, setPrompt] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const res = await call(`${base}?prompt=${picture.id}`)
        if (!res || !active) return
        if (!res.ok) { const text = await errorOf(res, 'The prompt could not be loaded.'); if (active) setError(text); return }
        const json = (await res.json()) as { prompt: string | null }
        if (active) setPrompt(json.prompt)
      } catch {
        if (active) setError('The prompt could not be loaded. Check your connection and open the picture again.')
      }
    })()
    return () => { active = false }
  }, [base, call, picture.id])

  return (
    <FinanceModal title={title} onClose={onClose} width="1240px">
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '2 1 480px', minWidth: 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture.url ?? ''} alt={title} style={{ display: 'block', width: '100%', maxHeight: '74vh', objectFit: 'contain', borderRadius: 8, background: colors.float }} />
          <a className="boe-btn boe-btn-ghost" style={{ marginTop: 10 }} href={picture.url ?? ''} target="_blank" rel="noreferrer">Open in a new tab</a>
        </div>
        <div style={{ flex: '1 1 300px', minWidth: 0 }}>
          {picture.instruction && (
            <div style={{ fontSize: 13, color: colors.primary, marginBottom: 12, overflowWrap: 'anywhere' }}>
              <b>Change asked for:</b> {picture.instruction}
            </div>
          )}
          <div style={{ fontSize: 13, fontWeight: 700, color: colors.primary, marginBottom: 6 }}>
            {picture.parentId ? 'Prompt this picture was edited with' : 'Prompt this picture was made with'}
          </div>
          {error ? <div className="boe-alert-red" role="alert" style={{ fontSize: 13 }}>{error}</div>
            : prompt === undefined ? <div style={{ fontSize: 13, color: colors.secondary }}>Loading...</div>
              : prompt === null ? <div style={{ fontSize: 13, color: colors.secondary }}>Not kept: this picture was made before prompts were saved.</div>
                : (
                  <div tabIndex={0} role="region" aria-label="Prompt" style={{ fontSize: 13, lineHeight: 1.6, color: colors.primary, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: '66vh', overflowY: 'auto', padding: 12, borderRadius: 8, border: `1px solid ${colors.border}`, background: colors.raised }}>
                    {prompt}
                  </div>
                )}
        </div>
      </div>
    </FinanceModal>
  )
}

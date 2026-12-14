'use client'

// ── WHAT WAS ASKED OF OPERATIONS (owner, 14 Dec 2026) ────────────────────────
//
// Drawn inside the one "PI Vn awaiting operations review" notice: who changed
// the PI and when, the salesperson's reason, and every change against the
// version it replaced — Product, What changed, Was, Change to. Read under the
// viewer's own access: the version in force from the live PI rows, the one it
// replaced from its captured copy (order_pi_version_detail).

import { useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { colors } from '@/lib/tokens'
import { diffPi, normalizePi, type NormalizedPi } from '@/lib/orders/piEdit'
import { loadPiContentAsViewer } from '@/components/orders/PiEditor'
import { normalizeVersionContent } from '@/components/orders/PiVersionsPanel'
import { revisionChangeFooter, revisionChangeRows } from '@/lib/orders/piRevisionWithdraw'

const cell: React.CSSProperties = { padding: '6px 8px', borderTop: `1px solid ${colors.border}`, verticalAlign: 'top', textAlign: 'left' }
const head: React.CSSProperties = { ...cell, borderTop: 'none', fontSize: '11px', fontWeight: 600, color: colors.secondary, textTransform: 'uppercase', letterSpacing: '0.03em' }

export function PiRevisionChanges({ supabase, submissionId, previous, current, changedLine, reason, onOpenFull }: {
  supabase: SupabaseClient
  submissionId: string
  /** The version this one replaced. */
  previous: { id: string; versionNumber: number }
  current: number
  /** "PI changed by X · when", or null when unknown. */
  changedLine: string | null
  /** The salesperson's reason for the change. */
  reason: string | null
  /** Opens the full revised PI with its photos. */
  onOpenFull?: () => void
}) {
  const [pair, setPair] = useState<{ before: NormalizedPi; after: NormalizedPi } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let live = true
    void (async () => {
      const [now, before] = await Promise.all([
        loadPiContentAsViewer(supabase, submissionId),
        supabase.rpc('order_pi_version_detail', { p_version_id: previous.id }),
      ])
      if (!live) return
      const b = before.error ? null : normalizeVersionContent(before.data as { source: string; content: Record<string, unknown> | null })
      setPair(now && b ? { before: b, after: normalizePi(now) } : 'failed')
    })()
    return () => { live = false }
  }, [supabase, submissionId, previous.id])

  const rows = useMemo(() => (typeof pair === 'object' ? revisionChangeRows(diffPi(pair.before, pair.after), previous.versionNumber) : []), [pair, previous.versionNumber])

  return (
    <div className="order-notice-revision" data-pi-revision-changes="true" style={{ marginTop: '6px', display: 'grid', gap: '6px' }}>
      {changedLine && <span style={{ fontSize: '12.5px', color: colors.secondary }}>{changedLine}</span>}
      {reason && (
        <span style={{ fontSize: '12.5px' }}>
          <span style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: colors.secondary, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Reason for the change</span>
          {reason}
        </span>
      )}
      {pair === 'loading' && <span style={{ fontSize: '12.5px', color: colors.muted }}>Reading the changes…</span>}
      {pair === 'failed' && <span style={{ fontSize: '12.5px', color: colors.muted }}>The list of changes could not be read just now. Open the full PI to see them.</span>}
      {typeof pair === 'object' && (rows.length === 0
        ? <span style={{ fontSize: '12.5px', color: colors.muted }}>No change to the products or figures was found.</span>
        : (
          <div style={{ overflowX: 'auto', background: colors.base, border: `1px solid ${colors.border}`, borderRadius: '8px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
              <thead>
                <tr>
                  <th scope="col" style={head}>Product</th>
                  <th scope="col" style={head}>What changed</th>
                  <th scope="col" style={head}>Was (PI V{previous.versionNumber})</th>
                  <th scope="col" style={head}>Change to (PI V{current})</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td style={{ ...cell, fontWeight: 600 }}>{r.product}</td>
                    <td style={cell}>{r.what}</td>
                    <td style={{ ...cell, color: colors.secondary }}>{r.was}</td>
                    <td style={{ ...cell, fontWeight: 600 }}>{r.now}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {typeof pair === 'object' && (
        <span style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12.5px', color: colors.secondary }}>
          {revisionChangeFooter(rows.length, pair.before.grandTotal, pair.after.grandTotal)}
          {onOpenFull && (
            <button type="button" className="boe-btn-link" onClick={onOpenFull}
              style={{ background: 'none', border: 'none', padding: 0, color: colors.blue, cursor: 'pointer', fontSize: '12.5px', textDecoration: 'underline' }}>
              Open full PI V{current} with photos
            </button>
          )}
        </span>
      )}
    </div>
  )
}

'use client'

// Deleting a product on the quotation page (owner, 26 Dec 2026: the bin deleted at once, and only the last one could be brought back): the
// question before it, and Undo / Redo in the page's top bar with their keys. What a step does is in src/lib/quotations/removedLines.ts.

import { useEffect, useEffectEvent } from 'react'
import { Redo2, Undo2 } from 'lucide-react'
import { useDialogFocus } from '@/components/salesLeads/useDialogFocus'
import type { QuoteLine } from '@/lib/quotations/math'
import s from './quotations.module.css'

export const productName = (l: QuoteLine) => l.name.trim() || 'Product with no name'

export function DeleteProductDialog({ line, n, url, onClose, onDelete }: {
  line: QuoteLine; n: number; url: (path: string) => string; onClose: () => void; onDelete: () => void
}) {
  const ref = useDialogFocus<HTMLDivElement>(onClose)
  return (
    <div className={s.scrim} onClick={onClose}>
      <div ref={ref} tabIndex={-1} className={s.modal} style={{ maxWidth: 480 }} onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pdel-title" aria-describedby="pdel-text">
        <div className={s.cardHead}><h2 id="pdel-title">Delete this product?</h2><span className={s.spacer} /><button type="button" className={s.iconBtn} onClick={onClose} aria-label="Close">×</button></div>
        <div className={s.cardBody} style={{ display: 'grid', gap: 16 }}>
          <div className={s.pdel}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {line.image_path && <img src={url(line.image_path)} alt="" />}
            <p id="pdel-text" style={{ margin: 0 }}>
              Are you sure you want to delete this product?
              <b>{n}. {productName(line)}</b>
              <span className={`${s.small} ${s.muted}`}>Undo brings it back until you leave this page.</span>
            </p>
          </div>
          <div className={s.row} style={{ justifyContent: 'flex-end' }}>
            <button type="button" className={s.btn} onClick={onClose} autoFocus>Keep it</button>
            <button type="button" className={`${s.btn} ${s.btnDanger}`} onClick={onDelete}>Delete product</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// In a box, Ctrl+Z belongs to the typing.
const TYPING = 'input:not([type=checkbox]), textarea, select, [contenteditable]'

/** `undo` / `redo`: the product the next step brings back / deletes, null when there is none. */
export function UndoRedo({ undo, redo, count, disabled, onUndo, onRedo }: {
  undo: QuoteLine | null; redo: QuoteLine | null; count: number; disabled: boolean; onUndo: () => void; onRedo: () => void
}) {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || disabled) return
    const k = e.key.toLowerCase()
    const step = k === 'z' && !e.shiftKey ? undo && onUndo : k === 'y' || k === 'z' ? redo && onRedo : null
    // An open window (a picture, the studio) is in front of the products: the page under it does not change.
    if (!step || (e.target instanceof Element && e.target.closest(TYPING)) || document.querySelector('[role=dialog]')) return
    e.preventDefault()
    step()
  })
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  if (!undo && !redo) return null
  return (
    <span className={s.undoRedo} role="group" aria-label="Deleted products">
      <button type="button" className={s.btn} onClick={onUndo} disabled={!undo || disabled} aria-label={undo ? `Undo: bring back ${productName(undo)}` : 'Undo'} title={undo ? `Bring back ${productName(undo)} (Ctrl+Z)` : 'Nothing to undo'}>
        <Undo2 size={15} aria-hidden /> <span className={s.hideOnPhone}>Undo delete</span>{count > 1 && ` (${count})`}
      </button>
      <button type="button" className={s.btn} onClick={onRedo} disabled={!redo || disabled} aria-label={redo ? `Redo: delete ${productName(redo)} again` : 'Redo'} title={redo ? `Delete ${productName(redo)} again (Ctrl+Y)` : 'Nothing to redo'}>
        <Redo2 size={15} aria-hidden /> <span className={s.hideOnPhone}>Redo</span>
      </button>
    </span>
  )
}

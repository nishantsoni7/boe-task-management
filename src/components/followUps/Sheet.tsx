'use client'

// A native modal dialog: focus stays inside and Escape closes it. A bottom sheet on phones.
import { useEffect, useRef } from 'react'
import styles from './followUps.module.css'

export function Sheet({ label, onClose, children, className, style }: {
  label: string; onClose: () => void; children: React.ReactNode; className?: string; style?: React.CSSProperties
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal?.()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className ?? styles.sheet}
      style={style}
      aria-label={label}
      onCancel={e => { e.preventDefault(); onClose() }}
      // The task drawer closes on Escape too; this one is on top, so it keeps the key.
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className={styles.sheetBody}>{children}</div>
    </dialog>
  )
}

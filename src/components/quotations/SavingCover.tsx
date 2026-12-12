'use client'

import { useLayoutEffect, useRef } from 'react'
import s from './quotations.module.css'

// The whole page waits while a quotation saves (owner, 12 Dec 2026). A modal <dialog> does the blocking: the browser makes everything
// behind it unclickable and untypable, the side bar and the floating buttons too. It closes only when the save ends.
export function SavingCover() {
  const ref = useRef<HTMLDialogElement>(null)
  // A layout effect, so it is closed while still on the page: that puts the cursor back where it was (Ctrl+S while typing).
  useLayoutEffect(() => { const d = ref.current; d?.showModal?.(); return () => d?.close?.() }, [])
  return (
    <dialog ref={ref} className={s.savingCover} aria-label="Saving" onCancel={e => e.preventDefault()} onKeyDown={e => { if (e.key === 'Escape') e.preventDefault() }}>
      <p role="status">Saving…</p>
    </dialog>
  )
}

'use client'

import { useEffect, useState } from 'react'
import styles from './portfolio.module.css'

/** A box that takes photos by drag-and-drop or by click. `onFiles` gets everything at once. */
export function DropZone({ label, disabled, onFiles, className = '' }: {
  label: string
  disabled?: boolean
  onFiles: (files: File[]) => void
  className?: string
}) {
  const [over, setOver] = useState(false)
  const take = (list: FileList | null) => { if (!disabled && list?.length) onFiles([...list]) }
  return (
    <label
      className={`${styles.add} ${over ? styles.over : ''} ${className}`}
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
    >
      <span>{label}</span>
      <input type="file" accept="image/*" multiple disabled={disabled}
        onChange={e => { take(e.target.files); e.target.value = '' }} />
    </label>
  )
}

/** A photo chosen but not uploaded yet. */
export function Thumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next) // eslint-disable-line react-hooks/set-state-in-effect -- the link lives exactly as long as this tile
    return () => URL.revokeObjectURL(next)
  }, [file])
  return (
    <div className={styles.pic}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
      {url && <img src={url} alt={file.name} />}
      <button type="button" className="boe-btn boe-btn-secondary" aria-label={`Do not add ${file.name}`} onClick={onRemove}>×</button>
    </div>
  )
}

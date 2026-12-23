'use client'

// The files of a quotation (23 Dec 2026): the documents strip at the top of the builder, and the same cards on a product row.
import { useRef, useState, type DragEvent } from 'react'
import { Lock, Paperclip, Plus, X } from 'lucide-react'
import { extOf, formatBytes } from '@/lib/salesLeads/files'
import { FILE_ACCEPT, MAX_DOCUMENTS, refusal, type QuoteDocument, type QuoteFile } from '@/lib/quotations/files'
import s from './quotations.module.css'

/** Uploads what was picked or dropped, one at a time, keeping what is on its way and what was refused (in words). */
export function useUploads(have: number, max: number, add: (f: File) => Promise<void>) {
  const [busy, setBusy] = useState<string[]>([])
  const [refused, setRefused] = useState<string[]>([])
  const [over, setOver] = useState(false)
  const take = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? [])
    const bad: string[] = []
    const good = files.filter(f => { const why = refusal(f); if (why) bad.push(`${f.name}: ${why}`); return !why })
    const room = Math.max(0, max - have - busy.length)
    for (const f of good.splice(room)) bad.push(`${f.name}: at most ${max} files here`)
    setRefused(bad)
    setBusy(b => [...b, ...good.map(f => f.name)])
    for (const f of good) {
      try { await add(f) }
      catch (e) { setRefused(r => [...r, `${f.name}: ${e instanceof Error ? e.message : 'the upload did not finish'}`]) }
      setBusy(b => { const i = b.indexOf(f.name); return b.filter((_, j) => j !== i) })
    }
  }
  const withFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')
  const drop = {
    onDragOver: (e: DragEvent) => { if (withFiles(e)) { e.preventDefault(); setOver(true) } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) },
    onDrop: (e: DragEvent) => { if (withFiles(e)) { e.preventDefault(); setOver(false); void take(e.dataTransfer.files) } },
  }
  return { busy, refused, over, take, drop, clear: () => setRefused([]) }
}
type Uploads = ReturnType<typeof useUploads>

/** Said beside every set of files: nothing here reaches the client's link, PDF or Excel. */
export const TeamOnly = () => <span className={`${s.small} ${s.muted} ${s.teamOnly}`} title="Never on the client's link, PDF or Excel"><Lock size={12} aria-hidden /> Team only</span>

export function AddFiles({ label, onPick }: { label: string; onPick: (files: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={() => ref.current?.click()}><Plus size={14} aria-hidden /> {label}</button>
      <input ref={ref} type="file" multiple hidden accept={FILE_ACCEPT} onChange={e => { onPick(Array.from(e.target.files ?? [])); e.target.value = '' }} />
    </>
  )
}

export function FileCards<F extends QuoteFile>({ files, editable, uploads, sub, onOpen, onRemove, removed, onUndo }: {
  files: F[]; editable: boolean; uploads: Uploads; sub?: (f: F) => string
  onOpen: (f: F) => void; onRemove: (f: F) => void; removed?: F | null; onUndo?: () => void
}) {
  return (
    <>
      {(files.length > 0 || uploads.busy.length > 0) && (
        <ul className={s.fileGrid}>
          {files.map(f => (
            <li key={f.path} className={s.fileCard}>
              <span className={s.fileExt} data-ext={extOf(f.name)} aria-hidden>{extOf(f.name).slice(0, 4)}</span>
              <button type="button" className={s.fileName} onClick={() => onOpen(f)} title="Open">
                <b>{f.name}</b><span>{[formatBytes(f.size), sub?.(f)].filter(Boolean).join(' · ')}</span>
              </button>
              {editable && <button type="button" className={`${s.iconBtn} ${s.fileRm}`} onClick={() => onRemove(f)} aria-label={`Remove ${f.name}`} title="Remove"><X size={15} aria-hidden /></button>}
            </li>
          ))}
          {uploads.busy.map((name, i) => (
            <li key={`busy${i}`} className={s.fileCard} role="status"><span className={s.fileExt} aria-hidden>{extOf(name).slice(0, 4)}</span><span className={s.fileName}><b>{name}</b><span>Uploading…</span></span></li>
          ))}
        </ul>
      )}
      {uploads.refused.length > 0 && (
        <div className={s.fileBad} role="alert">
          <span>{uploads.refused.map((r, i) => <span key={i}>Not added. {r}</span>)}</span>
          <button type="button" className={s.iconBtn} onClick={uploads.clear} aria-label="Dismiss"><X size={14} aria-hidden /></button>
        </div>
      )}
      {removed && onUndo && <div className={s.fileUndo} role="status">Removed {removed.name}. <button type="button" className={`${s.btn} ${s.btnSm}`} onClick={onUndo}>Undo</button></div>}
    </>
  )
}

/** The whole quotation's documents, first thing in the top panel so they are not missed. They save at once, without Save. */
export function DocumentsRow({ docs, editable, onAdd, onRemove, onRestore, onOpen }: {
  docs: QuoteDocument[]; editable: boolean
  onAdd: (f: File) => Promise<void>; onRemove: (d: QuoteDocument) => Promise<void>; onRestore: (d: QuoteDocument) => Promise<void>; onOpen: (f: QuoteFile) => void
}) {
  const uploads = useUploads(docs.length, MAX_DOCUMENTS, onAdd)
  const [removed, setRemoved] = useState<QuoteDocument | null>(null)
  if (!editable && docs.length === 0) return null
  const n = docs.length
  return (
    <div id="q-docs" className={`${s.prow} ${n ? s.docsHas : ''} ${uploads.over ? s.fileOver : ''}`} role="group" aria-label="Documents" {...(editable ? uploads.drop : {})}>
      <span className={s.tileLab}>Files</span>
      <div className={s.docsBody}>
        <div className={s.docsHead}>
          {n > 0
            ? <b className={s.docsTitle}><Paperclip size={15} aria-hidden /> {n} {n === 1 ? 'document' : 'documents'} attached. Read before pricing.</b>
            : <span className={`${s.small} ${s.muted}`}>No documents yet. Drop the client’s files here, or</span>}
          {n > 0 && <TeamOnly />}
          {editable && <span className={n ? s.docsAdd : undefined}><AddFiles label="Add documents" onPick={uploads.take} /></span>}
        </div>
        <FileCards files={docs} editable={editable} uploads={uploads} onOpen={onOpen}
          sub={d => [d.added_by, new Date(d.added_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })].filter(Boolean).join(' · ')}
          onRemove={d => { void onRemove(d).then(() => setRemoved(d)).catch(() => {}) }}
          removed={removed} onUndo={() => { const d = removed!; setRemoved(null); void onRestore(d).catch(() => setRemoved(d)) }} />
      </div>
    </div>
  )
}

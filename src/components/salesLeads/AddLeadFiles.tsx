'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, Upload, X } from 'lucide-react'
import type { createClient } from '@/lib/supabase/client'
import { ATTACHMENT_UPLOAD_CONCURRENCY, compressImageFile, mapWithConcurrency } from '@/lib/attachment-utils'
import { addEnquiryFiles } from '@/lib/salesLeads/api'
import {
  canPreview, extOf, fileKey, fileKind, formatBytes, LEAD_FILE_ACCEPT, LEAD_FILE_MAX_BYTES, LEAD_FILE_TYPES_LABEL, LEAD_FILES_BUCKET,
  LEAD_FILES_MAX, leadFilePath, leadFileType, refusalLine, sortIncoming, uploadErrorWords,
} from '@/lib/salesLeads/files'
import s from './salesLeads.module.css'

// The photos and files that came with an enquiry (owner, 2026-12-07). They can be picked, dropped anywhere on the page or
// pasted. Nothing leaves the browser until the lead is saved: a file needs the lead's own folder in the bucket. Then each one
// uploads, and all of them go on the lead in one call (add_sales_lead_enquiry_files, 20270923000000). A file that did not
// upload is shown with the reason, and the person tries again or goes on without it.

type Supabase = ReturnType<typeof createClient>

export type EnquiryFile = {
  id: string
  name: string
  size: number
  type: string
  status: 'waiting' | 'uploading' | 'ready' | 'failed'
  /** The object's path in the bucket, once it is up. */
  path: string | null
  error: string | null
  preview: string | null
  source: File
}

export function useEnquiryFiles(supabase: Supabase) {
  const [items, setItems] = useState<EnquiryFile[]>([])
  const [refusal, setRefusal] = useState('')
  const latest = useRef<EnquiryFile[]>([])
  const put = useCallback((next: EnquiryFile[]) => { latest.current = next; setItems(next) }, [])
  const patch = useCallback((id: string, change: Partial<EnquiryFile>) => {
    put(latest.current.map(x => (x.id === id ? { ...x, ...change } : x)))
  }, [put])
  const bucket = useCallback(() => supabase.storage.from(LEAD_FILES_BUCKET), [supabase])

  const add = useCallback((picked: readonly File[]) => {
    const have = latest.current
    const { take, refused } = sortIncoming(picked, have.length, new Set(have.map(x => fileKey(x.source))))
    setRefusal(refusalLine(refused))
    if (take.length === 0) return
    put([...have, ...take.map<EnquiryFile>(f => {
      const type = leadFileType(f) ?? f.type
      return {
        id: crypto.randomUUID(), name: f.name || 'File', size: f.size, type, status: 'waiting', path: null, error: null,
        preview: canPreview(type) ? URL.createObjectURL(f) : null, source: f,
      }
    })])
  }, [put])

  const remove = useCallback((id: string) => {
    const it = latest.current.find(x => x.id === id)
    if (!it || it.status === 'uploading') return
    if (it.path) void bucket().remove([it.path])
    if (it.preview) URL.revokeObjectURL(it.preview)
    put(latest.current.filter(x => x.id !== id))
  }, [bucket, put])

  /** Uploads what is not up yet into the lead's folder. True when every file is up. */
  const upload = useCallback(async (leadId: string): Promise<boolean> => {
    const todo = latest.current.filter(x => x.status !== 'ready')
    for (const it of todo) patch(it.id, { status: 'uploading', error: null })
    await mapWithConcurrency(todo, ATTACHMENT_UPLOAD_CONCURRENCY, async it => {
      try {
        // A photo is made smaller first; anything else goes as it is.
        const file = await compressImageFile(it.source)
        if (file.size > LEAD_FILE_MAX_BYTES) { patch(it.id, { status: 'failed', error: `Over ${formatBytes(LEAD_FILE_MAX_BYTES)}, even made smaller.` }); return }
        const path = leadFilePath(leadId, it.name, crypto.randomUUID().slice(0, 8))
        const { error } = await bucket().upload(path, file, { contentType: it.type, upsert: false })
        if (error) throw error
        patch(it.id, { status: 'ready', path, size: file.size })
      } catch (e) {
        patch(it.id, { status: 'failed', error: uploadErrorWords(e as { message?: string }) })
      }
    })
    return latest.current.every(x => x.status === 'ready')
  }, [bucket, patch])

  /** Forgets every file. `keepObjects` when they are on the lead now; otherwise what was uploaded is taken away again. */
  const clear = useCallback((keepObjects: boolean) => {
    const paths = latest.current.filter(x => x.path).map(x => x.path as string)
    if (!keepObjects && paths.length > 0) void bucket().remove(paths)
    for (const x of latest.current) if (x.preview) URL.revokeObjectURL(x.preview)
    put([])
    setRefusal('')
  }, [bucket, put])

  /** Puts the files that are up on the lead (those that failed are left out), then forgets them all. */
  const attach = useCallback(async (leadId: string) => {
    const ready = latest.current.filter(x => x.status === 'ready' && x.path).map(x => ({ path: x.path as string, name: x.name }))
    if (ready.length > 0) await addEnquiryFiles(supabase, leadId, ready)
    clear(true)
  }, [clear, supabase])

  // Leaving the page with files uploaded but never put on a lead: take them out of the bucket. Only an unmount runs this.
  const client = useRef(supabase)
  useEffect(() => { client.current = supabase }, [supabase])
  useEffect(() => () => {
    const paths = latest.current.filter(x => x.path).map(x => x.path as string)
    for (const x of latest.current) if (x.preview) URL.revokeObjectURL(x.preview)
    if (paths.length > 0) void client.current.storage.from(LEAD_FILES_BUCKET).remove(paths)
  }, [])

  return { items, refusal, add, remove, upload, attach, clear, dismissRefusal: () => setRefusal('') }
}

/**
 * Files dropped anywhere on the page, or pasted, go to `onFiles` while `on`. While not on, a dropped file is still caught, so the
 * browser never opens it in place of the form. A paste into a text box that also carries text stays text: copying cells from
 * Excel or words from Word puts a picture of them on the clipboard as well.
 */
export function usePageFiles(onFiles: (files: File[]) => void, on: boolean): boolean {
  const [over, setOver] = useState(false)
  const live = useRef({ onFiles, on })
  useEffect(() => { live.current = { onFiles, on } }, [onFiles, on])
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth += 1; if (live.current.on) setOver(true) }
    const overIt = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = live.current.on ? 'copy' : 'none' }
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (depth === 0) setOver(false) }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setOver(false)
      if (live.current.on) live.current.onFiles(Array.from(e.dataTransfer?.files ?? []))
    }
    const paste = (e: ClipboardEvent) => {
      if (!live.current.on) return
      const data = e.clipboardData
      const files = Array.from(data?.items ?? []).filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => f !== null)
      if (files.length === 0) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') && (data?.types ?? []).includes('text/plain')) return
      e.preventDefault()
      live.current.onFiles(files)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', overIt)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    document.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', overIt)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      document.removeEventListener('paste', paste)
    }
  }, [])
  return over && on
}

type Files = ReturnType<typeof useEnquiryFiles>

/** The field: the drop zone with its button (dragging is never the only way), then one tile per file. */
export function EnquiryFilesField({ files, locked }: { files: Files; locked: boolean }) {
  const picker = useRef<HTMLInputElement>(null)
  const empty = files.items.length === 0
  return (
    <div className={`${s.field} ${empty ? s.filesGrow : ''}`}>
      <div className={s.labelRow}>
        <div className={s.label} id="sales-add-files-label">Photos and files</div>
        {!empty && <span className={s.fileCount}>{files.items.length} of {LEAD_FILES_MAX}</span>}
      </div>
      <div className={`${s.drop} ${empty ? s.dropBig : ''}`}>
        <span className={s.dropIc} aria-hidden="true"><Upload /></span>
        <div className={s.dropText}>
          <b>Drop photos or files anywhere on this page</b>
          <span>or paste a screenshot or copied files with <kbd>Ctrl</kbd> + <kbd>V</kbd></span>
        </div>
        <button type="button" className="boe-btn boe-btn-secondary" disabled={locked} onClick={() => picker.current?.click()} aria-describedby="sales-add-files-hint">
          <span className={s.deskOnly}>Choose files</span><span className={s.phoneOnlyText}>Add photos or files</span>
        </button>
        <input
          ref={picker} type="file" multiple hidden accept={LEAD_FILE_ACCEPT} aria-labelledby="sales-add-files-label"
          onChange={e => { files.add(Array.from(e.target.files ?? [])); e.target.value = '' }}
        />
      </div>
      {!empty && (
        <ul className={s.fileList} aria-label="Files to attach">
          {files.items.map(f => (
            <li key={f.id} className={s.fileItem} data-status={f.status}>
              {f.preview
                // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of the file just picked; there is nothing to optimise
                ? <img className={s.fileThumb} src={f.preview} alt="" />
                : <span className={s.fileKind} data-kind={fileKind(f.type)} aria-hidden="true">{(extOf(f.name) || fileKind(f.type)).slice(0, 4).toUpperCase()}</span>}
              <span className={s.fileText}>
                <b title={f.name}>{f.name}</b>
                <span>{f.status === 'failed' ? f.error : f.status === 'uploading' ? 'Uploading…' : formatBytes(f.size)}</span>
              </span>
              {f.status === 'uploading'
                ? <LoaderCircle className={s.fileSpin} role="img" aria-label="Uploading" />
                : (
                  <button type="button" className={s.fileX} disabled={locked}aria-label={`Remove ${f.name}`} title="Remove" onClick={() => files.remove(f.id)}>
                    <X aria-hidden="true" />
                  </button>
                )}
            </li>
          ))}
        </ul>
      )}
      {files.refusal && (
        <div className={`${s.status} ${s.statusBad}`} role="alert">
          <span>{files.refusal} <button type="button" className={s.refuseOk} onClick={files.dismissRefusal}>OK</button></span>
        </div>
      )}
      <div className={s.hint} id="sales-add-files-hint">Up to {LEAD_FILES_MAX} files, {formatBytes(LEAD_FILE_MAX_BYTES)} each: {LEAD_FILE_TYPES_LABEL}.</div>
    </div>
  )
}

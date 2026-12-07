'use client'

import { useQuery } from '@tanstack/react-query'
import { FileSpreadsheet, FileText, Image as ImageIcon, Presentation } from 'lucide-react'
import { SALES_KEY, type LeadFile } from '@/lib/salesLeads/api'
import { canPreview, fileKind, formatBytes, LEAD_FILES_BUCKET, type FileKind } from '@/lib/salesLeads/files'
import type { createClient } from '@/lib/supabase/client'
import s from './leadBoard.module.css'

// The files on a lead's updates, drawn the same way in the Lead Board popup and in the Lead Master drawer (owner, 2026-12-07:
// "Show the files in the Lead Master drawer too"). Kept apart from WorkPanel so the Lead Master does not load the popup.

/**
 * The links to the files, signed for five minutes in one call, once `ready`: the bucket is private. Nothing is asked for a lead
 * with no files (every ClickUp lead), so opening a lead costs nothing more.
 */
export function useFileLinks(supabase: ReturnType<typeof createClient>, leadId: string, paths: string[], ready: boolean): Record<string, string> {
  const signed = useQuery({
    queryKey: [SALES_KEY, 'file-links', leadId, paths.join('|')],
    enabled: paths.length > 0 && ready,
    staleTime: 240_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(LEAD_FILES_BUCKET).createSignedUrls(paths, 300)
      if (error) throw error
      const links: Record<string, string> = {}
      for (const x of data ?? []) if (x.path && x.signedUrl) links[x.path] = x.signedUrl
      return links
    },
  })
  return signed.data ?? {}
}

/** The icon of a kind of file, where a picture cannot be drawn. */
export function KindIcon({ kind }: { kind: FileKind }) {
  if (kind === 'image') return <ImageIcon />
  if (kind === 'sheet') return <FileSpreadsheet />
  if (kind === 'slides') return <Presentation />
  return <FileText />
}

/**
 * The files of one update, under its words: pictures as small squares, everything else as a chip with its name and size. Both
 * open in a new tab through a link that is signed for five minutes (the bucket is private); until the links have come, the
 * squares and chips are there without one.
 */
export function FileList({ files, links }: { files: readonly LeadFile[]; links: Readonly<Record<string, string>> }) {
  return (
    <div className={s.mAtt}>
      {files.map(f => {
        const href = links[f.path]
        const label = `${f.name}, ${formatBytes(f.size)}`
        if (canPreview(f.type)) {
          return href
            ? (
              <a key={f.id} className={s.mAttImg} href={href} target="_blank" rel="noopener noreferrer" title={label}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL of a private file */}
                <img src={href} alt={f.name} loading="lazy" decoding="async" />
              </a>
            )
            : <span key={f.id} className={`${s.mAttImg} ${s.mAttWait}`} role="img" aria-label={`${label}, loading`} />
        }
        const inner = <><span className={s.mFileIc} aria-hidden="true"><KindIcon kind={fileKind(f.type)} /></span><span className={s.mFileName}>{f.name}</span><span className={s.mFileMeta}>{formatBytes(f.size)}</span></>
        return href
          ? <a key={f.id} className={s.mAttFile} href={href} target="_blank" rel="noopener noreferrer" title={label}>{inner}</a>
          : <span key={f.id} className={`${s.mAttFile} ${s.mAttWait}`} title={label}>{inner}</span>
      })}
    </div>
  )
}

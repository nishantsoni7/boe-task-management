import type { createClient } from '@/lib/supabase/client'
import { formatBytes, sanitizeFileName } from '@/lib/orderRequestAttachments'
import { newSubmissionId } from '@/lib/exhibitionLeads/draft'
import { addFiles, type FileRecord } from './api'
import type { FileKind } from './constants'

// Resumes and other files of a candidate. One rule, in two places: the bucket hiring-files refuses anything above
// 10 MB or outside this list (migration 20271034000000), and this file says so first, in words, before a byte leaves
// the browser. The path's first folder is the candidate: that is what the bucket's policies read.

type Supabase = ReturnType<typeof createClient>

export const HIRING_FILES_BUCKET = 'hiring-files'
export const HIRING_FILE_MAX_BYTES = 10 * 1024 * 1024

/** By extension: a browser's own type is not trusted (Windows can report a Word file oddly). */
const TYPE_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
}
export const HIRING_FILE_ACCEPT = Object.keys(TYPE_BY_EXT).map(e => `.${e}`).join(',')
export const HIRING_FILE_TYPES_LABEL = 'PDF, Word or a photo'

const extOf = (name: string) => /\.([A-Za-z0-9]{1,8})$/.exec(name.trim())?.[1].toLowerCase() ?? ''

/** The type the file will be stored as, or null when it is not a kind we keep. */
export function hiringFileType(file: { name: string; type: string }): string | null {
  return TYPE_BY_EXT[extOf(file.name)] ?? (Object.values(TYPE_BY_EXT).includes(file.type) ? file.type : null)
}

/** Why a picked file cannot be kept, in words; null when it can. */
export function refuseFile(file: { name: string; type: string; size: number }): string | null {
  if (!hiringFileType(file)) return `${file.name} is not a kind we keep (${HIRING_FILE_TYPES_LABEL})`
  if (file.size <= 0) return `${file.name} is empty`
  if (file.size > HIRING_FILE_MAX_BYTES) return `${file.name} is over ${formatBytes(HIRING_FILE_MAX_BYTES)}`
  return null
}

/** A browser can draw these large; Word and HEIC it cannot, so they open as a download. */
export const canPreview = (mime: string) => mime === 'application/pdf' || ['image/jpeg', 'image/png', 'image/webp'].includes(mime)

/**
 * A first guess at the person's name from a resume's file name, for a bulk upload: "Rahul_Sharma_Resume_2026.pdf"
 * becomes "Rahul Sharma". The words resume / CV / biodata / updated / final and bare numbers are dropped. Someone
 * corrects it when they open the resume; it only has to be findable until then.
 */
export function nameFromFileName(fileName: string): string {
  const stem = fileName.replace(/\.[A-Za-z0-9]{1,8}$/, '')
  const words = stem
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_.\-()[\],+]+/)
    .filter(w => w && !/^\d+$/.test(w) && !/^(resume|cv|biodata|bio|data|updated|final|new|latest|copy|my|of)$/i.test(w))
  const name = words.map(w => (w === w.toUpperCase() || w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ')
  return (name || 'Resume').slice(0, 120)
}

export const hiringFilePath = (candidateId: string, fileName: string) =>
  `${candidateId}/${newSubmissionId().slice(0, 8)}-${sanitizeFileName(fileName)}`

/** Upload the files into the candidate's folder, then record them in one call. Throws a sentence on failure. */
export async function uploadCandidateFiles(s: Supabase, candidateId: string, files: { file: File; kind: FileKind }[]): Promise<number> {
  const records: FileRecord[] = []
  for (const { file, kind } of files) {
    const type = hiringFileType(file)
    if (!type) throw new Error(refuseFile(file) ?? 'This file cannot be kept.')
    const path = hiringFilePath(candidateId, file.name)
    const { error } = await s.storage.from(HIRING_FILES_BUCKET).upload(path, file, { contentType: type, upsert: false, cacheControl: '3600' })
    if (error) {
      const m = (error.message ?? '').toLowerCase()
      throw new Error(/row-level security|unauthorized|403/.test(m) ? 'Your access level cannot add files.'
        : /too large|exceeded|413/.test(m) ? `${file.name} is over ${formatBytes(HIRING_FILE_MAX_BYTES)}.`
        : `${file.name} did not finish uploading. Check the connection and try again.`)
    }
    records.push({ path, file_name: file.name.slice(0, 200), mime_type: type, size_bytes: file.size, kind })
  }
  let added = 0
  for (let i = 0; i < records.length; i += 10) added += (await addFiles(s, candidateId, records.slice(i, i + 10))).added // the function takes 10 a call
  return added
}

/** Five minutes is plenty to read it; the link is not kept. */
export async function signedFileUrl(s: Supabase, path: string, download?: string): Promise<string | null> {
  const { data, error } = await s.storage.from(HIRING_FILES_BUCKET).createSignedUrl(path, 300, download ? { download } : undefined)
  return error ? null : data.signedUrl
}

/** After remove_hiring_file: the stored copy may now be deleted (no row names it). A failure only leaves an orphan. */
export async function deleteStoredFile(s: Supabase, path: string): Promise<void> {
  await s.storage.from(HIRING_FILES_BUCKET).remove([path])
}

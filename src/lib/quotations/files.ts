// Files on a quotation (owner, 23 Dec 2026; 20271054000000): drawings on a product, documents on the whole quotation. Team only.
import { extOf, formatBytes } from '@/lib/salesLeads/files'
import { sanitizeFileName } from '@/lib/orderRequestAttachments'
import type { createClient } from '@/lib/supabase/client'

type Supabase = ReturnType<typeof createClient>

export const FILES_BUCKET = 'quotation-files'
export const FILE_MAX_BYTES = 25 * 1024 * 1024
/** The database's own limits. */
export const MAX_LINE_FILES = 10
export const MAX_DOCUMENTS = 20

export type QuoteFile = { path: string; name: string; size: number }
export type QuoteDocument = QuoteFile & { id: string; added_at: string; added_by: string | null }

// The type is taken from the extension: Windows gives a CAD drawing none, and a CSV the Excel one.
const TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', txt: 'text/plain', dwg: 'application/acad', dxf: 'image/vnd.dxf',
}
export const FILE_ACCEPT = Object.keys(TYPE_BY_EXT).map(e => `.${e}`).join(',')

/** Why this file cannot be added, in words, or null when it can. */
export function refusal(file: { name: string; size: number }): string | null {
  if (!TYPE_BY_EXT[extOf(file.name)]) return 'not a kind we keep (photo, PDF, Word, Excel, PowerPoint, text, DWG or DXF)'
  if (file.size <= 0) return 'the file is empty'
  if (file.size > FILE_MAX_BYTES) return `over ${formatBytes(FILE_MAX_BYTES)}`
  return null
}

export async function uploadQuoteFile(s: Supabase, userId: string, file: File): Promise<QuoteFile> {
  const path = `${userId}/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`
  const { error } = await s.storage.from(FILES_BUCKET).upload(path, file, { contentType: TYPE_BY_EXT[extOf(file.name)], upsert: false })
  if (error) throw new Error('the upload did not finish; check the connection and try again')
  return { path, name: file.name.slice(-200), size: file.size }
}

/** Opens in a new tab (PDF, picture) or downloads (the browser cannot show it). The tab is opened before the wait, or it is blocked. */
export async function openQuoteFile(s: Supabase, file: QuoteFile): Promise<void> {
  const shown = /^(pdf|jpe?g|png|webp|txt)$/.test(extOf(file.name))
  const tab = shown ? window.open('', '_blank') : null
  const { data, error } = await s.storage.from(FILES_BUCKET).createSignedUrl(file.path, 300, shown ? undefined : { download: file.name })
  if (error || !data) { tab?.close(); throw new Error('The file could not be opened. Try again.') }
  if (tab) { tab.opener = null; tab.location.href = data.signedUrl } else window.location.assign(data.signedUrl)
}

export async function fetchDocuments(s: Supabase, id: string): Promise<QuoteDocument[]> {
  const { data, error } = await s.rpc('quotation_documents_list', { p_id: id })
  if (error) throw error
  return (data ?? []) as QuoteDocument[]
}
export async function addDocument(s: Supabase, id: string, f: QuoteFile): Promise<void> {
  const { error } = await s.rpc('quotation_document_add', { p_id: id, p_path: f.path, p_name: f.name, p_size: f.size })
  if (error) throw new Error(error.message.includes('at most') ? `at most ${MAX_DOCUMENTS} documents on a quotation` : 'it could not be added to the quotation')
}
export async function removeDocument(s: Supabase, documentId: string): Promise<void> {
  const { error } = await s.rpc('quotation_document_remove', { p_document: documentId })
  if (error) throw new Error('The document could not be removed. Try again.')
}

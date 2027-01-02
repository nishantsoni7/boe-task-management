// Messages between two people: what is sent, and what the chat shows. Who may read and write is the database's rule
// (20271109000000_direct_messages.sql).

import type { SupabaseClient } from '@supabase/supabase-js'
import { compressImageFile, getExt } from '@/lib/attachment-utils'
import { istDateOf } from '@/lib/istDate'

export type DirectMessage = {
  id: string; sender_id: string; recipient_id: string; body: string; task_id: string | null
  file_path: string | null; file_name: string | null; created_at: string; read_at: string | null
}
export type Chat = { other_id: string; other_name: string; sender_id: string; body: string; file_name: string | null; task_id: string | null; created_at: string; unread: number }

export const MESSAGE_COLUMNS = 'id, sender_id, recipient_id, body, task_id, file_path, file_name, created_at, read_at'
export const MESSAGE_MAX = 4000

/** The same value the database keeps for these two people. */
export const pairOf = (a: string, b: string): string => (a < b ? `${a}:${b}` : `${b}:${a}`)

/** A message being written. Every message it will become already has its id, so a repeated send is not a second message. */
export type MessageDraft = { id: string; text: string; files: { id: string; file: File }[]; task: boolean; due: string; high: boolean }
export const blankMessage = (today: string): MessageDraft => ({ id: crypto.randomUUID(), text: '', files: [], task: false, due: today, high: false })
/** Changed words are a new message: the earlier send may have arrived after all. */
export const withText = (d: MessageDraft, text: string): MessageDraft =>
  ({ ...d, text, id: crypto.randomUUID(), files: d.files.map(f => ({ ...f, id: crypto.randomUUID() })) })

/** One message for the words; with files, one per file and the words on the first. */
export const partsOf = (d: MessageDraft): { id: string; body: string; file: File | null }[] =>
  d.files.length === 0 ? [{ id: d.id, body: d.text.trim(), file: null }] : d.files.map((f, i) => ({ id: f.id, body: i === 0 ? d.text.trim() : '', file: f.file }))

/** What is still to send once the first part has gone. */
export const afterFirstPart = (d: MessageDraft): MessageDraft => ({ ...d, text: '', files: d.files.slice(1) })

/** A task written as a message: its first line is the task, everything is the details when there is more. */
export function taskFromText(text: string): { title: string; note: string } {
  const all = text.trim(), first = all.split('\n')[0].trim()
  const title = first.length > 300 ? `${first.slice(0, 299)}…` : first
  return { title, note: title === all ? '' : all }
}

const NOT_SENT = 'The message was not sent. Please try again.'
const isRepeat = (e: { code?: string; statusCode?: string; message?: string } | null) => !!e && (e.code === '23505' || e.statusCode === '409' || /already exists/i.test(e.message ?? ''))

/** null = sent. Otherwise why not. */
export async function sendMessage(supabase: SupabaseClient, me: string, to: string, part: { id: string; body: string; file?: File | null; taskId?: string }): Promise<string | null> {
  let file: { file_path: string; file_name: string } | null = null
  if (part.file) {
    const ready = await compressImageFile(part.file)
    if (ready.size > 10 * 1024 * 1024) return `${part.file.name} is over 10 MB. Please send a smaller file.`
    const path = `${me}/${part.id}.${getExt(ready.name)}`
    const { error } = await supabase.storage.from('message-files').upload(path, ready, { upsert: false })
    if (error && !isRepeat(error)) { console.error('[messages] upload failed:', error.message); return `${part.file.name} was not sent. Please try again.` }
    file = { file_path: path, file_name: part.file.name.slice(-300) }
  }
  const { error } = await supabase.from('direct_messages').insert({ id: part.id, recipient_id: to, body: part.body, task_id: part.taskId ?? null, ...file })
  if (!error || isRepeat(error)) return null
  console.error('[messages] not sent:', error.message)
  return error.code === '42501' ? 'This person cannot get messages here yet.' : NOT_SENT
}

export async function markMessagesRead(supabase: SupabaseClient, from: string, until: string): Promise<boolean> {
  const { error } = await supabase.rpc('mark_messages_read', { p_from: from, p_until: until })
  if (error) console.error('[messages] not marked as seen:', error.message)
  return !error
}

/** The chat by day, oldest first. Days are India's. */
export function byDay(messages: DirectMessage[]): { day: string; messages: DirectMessage[] }[] {
  const days: { day: string; messages: DirectMessage[] }[] = []
  for (const m of messages) {
    const day = istDateOf(m.created_at)
    if (days[days.length - 1]?.day === day) days[days.length - 1].messages.push(m)
    else days.push({ day, messages: [m] })
  }
  return days
}

/** One line for the list of chats. */
export const previewOf = (c: Pick<Chat, 'body' | 'file_name' | 'sender_id'>, me: string): string =>
  `${c.sender_id === me ? 'You: ' : ''}${c.body.trim().replace(/\s+/g, ' ') || c.file_name || ''}`

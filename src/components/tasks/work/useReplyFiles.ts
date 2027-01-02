'use client'

// Files waiting in a reply box. One queue per person and task, kept outside the screen like the typed words: opening another
// task loses nothing. The uploading itself is the task page's own queue (commentAttachments.ts).

import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ATTACHMENT_UPLOAD_CONCURRENCY, compressImageFile } from '@/lib/attachment-utils'
import { canonicalAttachmentRef } from '@/lib/tasks/attachmentStorage'
import { createAttachmentQueue, type AttachmentQueue } from '@/lib/tasks/commentAttachments'

type Waiting = { queue: AttachmentQueue; listen: (fn: () => void) => () => void }
const waiting = new Map<string, Waiting>()

function waitingFor(supabase: SupabaseClient, me: string, taskId: string): Waiting {
  const key = `${me}:${taskId}`
  const known = waiting.get(key)
  if (known) return known
  const listeners = new Set<() => void>()
  const made: Waiting = {
    listen: fn => { listeners.add(fn); return () => { listeners.delete(fn) } },
    queue: createAttachmentQueue({
      taskId,
      compress: compressImageFile,
      upload: (path, file) => supabase.storage.from('task-attachments').upload(path, file, { upsert: false }),
      publicUrl: canonicalAttachmentRef,
      deleteObject: async path => {
        const { error } = await supabase.storage.from('task-attachments').remove([path])
        if (error) console.error('[work] removed file not deleted:', error.message)
      },
      onChange: () => listeners.forEach(fn => fn()),
      concurrency: ATTACHMENT_UPLOAD_CONCURRENCY,
    }),
  }
  waiting.set(key, made)
  return made
}

/** The same queue, outside the open task: for an answer given from the list. */
export const replyFiles = (supabase: SupabaseClient, me: string, taskId: string): AttachmentQueue => waitingFor(supabase, me, taskId).queue

export function useReplyFiles(supabase: SupabaseClient, me: string, taskId: string): AttachmentQueue {
  const { queue, listen } = waitingFor(supabase, me, taskId)
  useSyncExternalStore(listen, queue.items, queue.items)
  return queue
}

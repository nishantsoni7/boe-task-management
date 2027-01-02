'use client'

// What was said on a task, and saying something: shared by the two task screens.

import { useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDragAndPaste } from '@/hooks/useDragAndPaste'
import { filterAcceptedFiles } from '@/lib/attachment-utils'
import { failureSummary } from '@/lib/tasks/commentAttachments'
import { readTaskSecondary } from '@/lib/tasks/taskDetailLoad'
import { postComment } from '@/lib/tasks/work/workActions'
import type { WorkTask } from '@/lib/tasks/work/workList'
import type { LogEntry } from '@/lib/types'
import { useReplyFiles } from './useReplyFiles'

/** A line somebody wrote, as opposed to a change the system recorded. A reason on a status change is something they wrote. */
const isComment = (e: LogEntry) =>
  (e.action === 'note_added' && e.note !== 'Description updated.') || e.action === 'comment_added' || (e.action === 'status_changed' && !!e.note?.trim())

export function useTaskTalk(supabase: SupabaseClient, task: WorkTask) {
  // Keyed by what moves when anybody does something, so the list's own refresh brings new comments here too.
  const activity = useQuery({
    queryKey: ['tasks', 'work-activity', task.id, task.last_update_at, task.last[0]?.created_at ?? null],
    queryFn: async () => {
      const read = await readTaskSecondary(supabase, task.id)
      if (read.status === 'error') throw new Error(read.message)
      return read
    },
    placeholderData: old => old,
    staleTime: 30 * 1000,
  })
  const comments = useMemo(() => (activity.data?.log ?? []).filter(isComment).reverse(), [activity.data])
  const history = useMemo(() => (activity.data?.log ?? []).filter(e => !isComment(e) || e.action === 'status_changed').reverse(), [activity.data])
  return { activity, comments, history }
}

/** The words and files of one reply. `onSent` runs as soon as it is saved, before the list is read again. */
export function useReply({ supabase, me, task, draft, onDraft, onSent }: {
  supabase: SupabaseClient; me: string; task: WorkTask; draft: string; onDraft: (text: string) => void; onSent?: () => void
}) {
  const queryClient = useQueryClient()
  const files = useReplyFiles(supabase, me, task.id)
  const [posting, setPosting] = useState(false)
  const postingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)

  const addFiles = (incoming: File[]) => {
    const { accepted, rejectedNames } = filterAcceptedFiles(incoming)
    setError(rejectedNames.length ? `This kind of file cannot be added: ${rejectedNames.join(', ')}` : null)
    files.add(accepted)
  }
  const { dropActive, ...drop } = useDragAndPaste(addFiles)
  const waiting = files.items()
  const empty = !draft.trim() && waiting.length === 0

  const send = async () => {
    if (postingRef.current || empty) return
    postingRef.current = true
    setPosting(true)
    setError(null)
    const result = await postComment(supabase, task, me, draft, files).catch(() => ({ ok: false as const, commentSent: false, message: 'Your reply was not sent. Please try again.' }))
    if (result.ok) {
      onSent?.()
      onDraft('')
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work'] })
      await queryClient.invalidateQueries({ queryKey: ['tasks', 'work-activity', task.id] })
    } else {
      if (result.commentSent) onDraft('')
      setError(result.message)
    }
    postingRef.current = false
    setPosting(false)
  }

  return { files, waiting, empty, addFiles, drop, dropActive, posting, trouble: error ?? failureSummary(waiting), error, send }
}

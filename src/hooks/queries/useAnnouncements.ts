'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { MyAnnouncement } from '@/lib/announcements'

// The signed-in person's active announcements, as public.my_announcements()
// decides them: named recipient, live today in India, with their own read time.
//
// ONE QUERY FEEDS THE BANNER, THE HEADER PANEL AND THE ANNOUNCEMENTS PAGE, so
// opening an announcement updates all three. This query only reads; the
// announcement page records the opening (useAcknowledgeAnnouncement). Keyed by the signed-in user so one person's list
// can never be shown to the next person on the same browser.
export const announcementKeys = {
  mine: (userId: string | null) => ['announcements', 'mine', userId] as const,
}

export function useMyAnnouncements(userId: string | null, enabled = true) {
  return useQuery<MyAnnouncement[]>({
    queryKey: announcementKeys.mine(userId),
    enabled: !!userId && enabled,
    queryFn: async () => {
      const { data, error } = await createClient().rpc('my_announcements')
      if (error) throw error
      return (data ?? []) as MyAnnouncement[]
    },
    staleTime: 60_000,
  })
}

/**
 * Called each time the signed-in person opens an announcement (the RPC takes no user): marks it
 * read (first time kept) and records one view (20271018000000).
 */
export function useAcknowledgeAnnouncement(userId: string | null) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (announcementId: string) => {
      const { data, error } = await createClient().rpc('acknowledge_announcement', { p_id: announcementId })
      if (error) throw error
      return { announcementId, readAt: data as string }
    },
    onSuccess: ({ announcementId, readAt }) => {
      qc.setQueryData<MyAnnouncement[]>(announcementKeys.mine(userId), list =>
        list?.map(a => (a.id === announcementId ? { ...a, read_at: a.read_at ?? readAt } : a)))
      void qc.invalidateQueries({ queryKey: announcementKeys.mine(userId) })
    },
  })
}

/**
 * A short-lived signed URL for one file; storage RLS decides whether it is issued.
 * `downloadAs` makes the browser save it under the name it was uploaded with
 * (the stored key is generated).
 */
export async function signAnnouncementFile(path: string, ttlSeconds: number, downloadAs?: string): Promise<string> {
  const { data, error } = await createClient().storage
    .from('announcement-files')
    .createSignedUrl(path, ttlSeconds, downloadAs ? { download: downloadAs } : undefined)
  if (error || !data?.signedUrl) throw error ?? new Error('Could not open the file.')
  return data.signedUrl
}

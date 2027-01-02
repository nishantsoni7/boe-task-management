import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { MESSAGE_COLUMNS, pairOf, type Chat, type DirectMessage } from '@/lib/tasks/work/messages'

// shortcut: read again every few seconds while the window is in view; move to Supabase realtime if people complain about the delay.
const WHILE_OPEN = 10 * 1000

/** How many messages nobody has opened yet, sent to me. For the menu and the Modules page. */
export function useUnreadMessages(me: string | null): number {
  return useQuery<number>({
    queryKey: ['messages', 'unread', me],
    queryFn: async () => {
      const { count, error } = await createClient().from('direct_messages').select('id', { count: 'exact', head: true }).eq('recipient_id', me as string).is('read_at', null)
      if (error) throw error
      return count ?? 0
    },
    enabled: !!me,
    staleTime: WHILE_OPEN,
    refetchInterval: 30 * 1000,
  }).data ?? 0
}

/** One person's chats, newest first: mine, or anybody's for the admin. */
export function useChats(person: string | null) {
  return useQuery<Chat[]>({
    queryKey: ['messages', 'chats', person],
    queryFn: async () => {
      const { data, error } = await createClient().rpc('message_conversations', { p_person: person })
      if (error) throw error
      return (data ?? []) as Chat[]
    },
    enabled: !!person,
    staleTime: 5 * 1000,
    refetchInterval: WHILE_OPEN,
  })
}

/** Everybody I can write to. */
export function useMessagePeople(me: string) {
  return useQuery<string[]>({
    queryKey: ['messages', 'people', me],
    queryFn: async () => {
      const { data, error } = await createClient().rpc('message_people')
      if (error) throw error
      return (data ?? []) as string[]
    },
    staleTime: 5 * 60 * 1000,
  })
}

/** The newest messages of one chat, oldest first. */
export function useChat(person: string | null, other: string | null, limit: number) {
  return useQuery<{ messages: DirectMessage[]; older: boolean }>({
    queryKey: ['messages', 'chat', person && other ? pairOf(person, other) : null, limit],
    queryFn: async () => {
      const { data, error } = await createClient().from('direct_messages').select(MESSAGE_COLUMNS)
        .eq('pair', pairOf(person as string, other as string)).order('created_at', { ascending: false }).limit(limit + 1)
      if (error) throw error
      const rows = (data ?? []) as DirectMessage[]
      return { messages: rows.slice(0, limit).reverse(), older: rows.length > limit }
    },
    enabled: !!person && !!other,
    staleTime: 5 * 1000,
    refetchInterval: WHILE_OPEN,
    // "Show older" keeps what is on screen; another chat does not.
    placeholderData: (old, query) => (query?.queryKey[2] === (person && other ? pairOf(person, other) : null) ? keepPreviousData(old) : undefined),
  })
}

/** Private files open through a link that stops working after an hour. */
export function useMessageFile(path: string | null) {
  return useQuery<string>({
    queryKey: ['messages', 'file', path],
    queryFn: async () => {
      const { data, error } = await createClient().storage.from('message-files').createSignedUrl(path as string, 3600)
      if (error) throw error
      return data.signedUrl
    },
    enabled: !!path,
    staleTime: 50 * 60 * 1000,
    refetchInterval: 50 * 60 * 1000,
  })
}

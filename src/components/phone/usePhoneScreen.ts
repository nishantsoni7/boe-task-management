'use client'

import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { PhoneMe, PhoneScreen } from '@/lib/phone/types'

const GIVE_UP_MS = 20_000

/** Nothing on a phone may load for ever: after this long it is an error with a Try again button. */
function orGiveUp<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('This is taking too long. Check your connection and try again.')), GIVE_UP_MS) })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

/** One request with the sign-in, or to the sign-in page when there is none. */
export async function phoneFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  return orGiveUp((async () => {
    const { data: { session } } = await createClient().auth.getSession()
    let res: Response | null = null
    if (session) {
      try {
        res = await fetch(path, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${session.access_token}` } })
      } catch {
        throw new Error('Could not reach BOE One. Check your connection and try again.')
      }
    }
    if (!res || res.status === 401) {
      window.location.replace(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)
      throw new Error('Sign in again to continue.')
    }
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error ?? 'This could not be loaded. Try again.')
    return body as T
  })())
}

const ME_KEY = ['phone-me']

/** Who is asking, for the bottom bar: every screen's answer carries it, so it needs no request of its own. */
export const usePhoneMe = () => useQuery<PhoneMe>({ queryKey: ME_KEY, queryFn: skipToken, staleTime: Infinity }).data

/** Everything one screen shows. Held in memory only: attendance, money and salary are never stored on the phone. */
export function usePhoneScreen<T extends { me: PhoneMe }>(screen: PhoneScreen, query = '') {
  const qc = useQueryClient()
  return useQuery<T, Error>({
    queryKey: ['phone', screen, query],
    queryFn: async () => {
      const body = await phoneFetch<T>(`/api/phone/${screen}${query}`)
      qc.setQueryData(ME_KEY, body.me)
      return body
    },
    staleTime: 30_000,
    // Reopening the app from the background shows today, not this morning. Money keeps the owner's older rule that
    // Finance never re-reads on return (financeRefreshPolicy.test.ts); it re-reads when its screen is opened.
    refetchOnWindowFocus: screen !== 'money',
  })
}

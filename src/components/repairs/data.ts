'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { fetchAllRows } from '@/lib/supabasePaging'
import { toJpeg } from '@/lib/inventory/images'
import { REPAIR_BUCKET, fileKind, type Entry, type Issue, type MediaRow, type Vendor, type Waiting } from '@/lib/repairs/repairs'
import type { UserProfile } from '@/lib/types'

export const REPAIRS_KEY = 'repairs'
export type Supabase = ReturnType<typeof createClient>

/** The signed-in person, the client, and which buttons to show. The database re-checks every write. */
export function useRepairs() {
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const queryClient = useQueryClient()
  const [profile, setProfile] = useState<UserProfile | null>(null)

  useEffect(() => {
    let active = true
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const p = await queryClient.ensureQueryData(profileQueryOptions(queryClient, session.user.id))
      if (active) setProfile(p as UserProfile)
    })()
    return () => { active = false }
  }, [supabase, queryClient])

  const access = useQuery({
    queryKey: [REPAIRS_KEY, 'access'],
    queryFn: async () => {
      const [report, handle, approve] = await Promise.all(['create', 'edit', 'approve'].map(p_action => supabase.rpc('repairs_can', { p_action })))
      return { canReport: report.data === true, canHandle: handle.data === true, canApprove: approve.data === true }
    },
  })

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }, [supabase, router])

  return { supabase, profile, canReport: false, canHandle: false, canApprove: false, ...access.data, signOut }
}

export const useRefresh = () => {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: [REPAIRS_KEY] }),
      queryClient.invalidateQueries({ queryKey: ['for-you', 'work', 'repairs'] }),
    ])
  }, [queryClient])
}

const ISSUE = 'id,number,order_id,old_order_id,order_number,project,city,product_code,product_name,ordered_qty,image_path,pieces,problem,'
  + 'reported_by,created_at,status,who,plan,finish_by,cost,approval_due,approved_cost,version,resolved_at,'
  + 'reporter:users!reported_by(full_name),planner:users!planned_by(full_name),vendor:repair_vendors(id,name,phone)'

const fail = (error: { message: string } | null) => { if (error) throw new Error(error.message) }

export async function readWaiting(supabase: Supabase): Promise<Waiting[]> {
  const { data, error } = await supabase.rpc('repair_waiting')
  fail(error)
  return (data ?? []) as Waiting[]
}
export const useWaiting = (supabase: Supabase) =>
  useQuery({ queryKey: [REPAIRS_KEY, 'waiting'], queryFn: () => readWaiting(supabase), refetchInterval: 2 * 60_000 })

/** Links to product pictures. A picture that cannot be read is a blank box, never a broken list. */
export async function pictures(body: { issues: string[] } | { kind: string; order: string }): Promise<Record<string, string>> {
  const ask = async (b: object) => {
    const res = await fetch('/api/repairs/pictures', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).catch(() => null)
    return res?.ok ? ((await res.json()) as { urls: Record<string, string> }).urls : {}
  }
  if (!('issues' in body)) return ask(body)
  const parts: string[][] = []
  for (let i = 0; i < body.issues.length; i += 100) parts.push(body.issues.slice(i, i + 100))
  return Object.assign({}, ...await Promise.all(parts.map(issues => ask({ issues }))))
}

export function useIssues(supabase: Supabase) {
  const list = useQuery({
    queryKey: [REPAIRS_KEY, 'list'],
    queryFn: async () => {
      const result = await fetchAllRows<Issue>((from, to) => supabase.from('repair_issues').select(ISSUE).order('number').range(from, to))
      if (!result.ok) throw new Error(result.error)
      return result.rows
    },
  })
  const ids = (list.data ?? []).filter(i => i.image_path).map(i => i.id)
  const images = useQuery({ queryKey: [REPAIRS_KEY, 'pictures', ids], enabled: ids.length > 0, staleTime: 30 * 60_000, queryFn: () => pictures({ issues: ids }) })
  return { ...list, urls: images.data ?? {} }
}

export function useIssue(supabase: Supabase, id: string) {
  return useQuery({
    queryKey: [REPAIRS_KEY, 'one', id],
    queryFn: async () => {
      const [issue, entries, media, urls, contact] = await Promise.all([
        supabase.from('repair_issues').select(ISSUE).eq('id', id).maybeSingle(),
        supabase.from('repair_entries')
          .select('id,kind,body,author,asked,answered_at,created_at,writer:users!author(full_name),target:users!asked(full_name)')
          .eq('issue_id', id).order('created_at').order('id'),
        supabase.from('repair_media').select('id,entry_id,path,is_video,created_at').eq('issue_id', id).order('created_at').order('id'),
        pictures({ issues: [id] }),
        supabase.rpc('repair_contact', { p_issue: id }),
      ])
      fail(issue.error); fail(entries.error); fail(media.error)
      const rows = (media.data ?? []) as MediaRow[]
      const signed = rows.length ? await supabase.storage.from(REPAIR_BUCKET).createSignedUrls(rows.map(m => m.path), 3600) : { data: [], error: null }
      fail(signed.error)
      const links: Record<string, string> = Object.fromEntries(signed.data!.map((d: { path: string | null; signedUrl: string }) => [d.path, d.signedUrl]))
      return {
        issue: issue.data as unknown as Issue | null,
        entries: (entries.data ?? []) as unknown as Entry[],
        media: rows.map(m => ({ ...m, url: links[m.path] ?? '' })),
        picture: urls[id] ?? null,
        contact: contact.data as { name: string | null; phone: string | null; salesperson: string | null } | null,
      }
    },
  })
}

export const useVendors = (supabase: Supabase) => useQuery({
  queryKey: [REPAIRS_KEY, 'vendors'],
  queryFn: async () => {
    const { data, error } = await supabase.from('repair_vendors')
      .select('id,name,phone,city,skills,brief,added:users!created_by(full_name)').order('name')
    fail(error)
    return data as unknown as Vendor[]
  },
})

export const usePeople = (supabase: Supabase) => useQuery({
  queryKey: [REPAIRS_KEY, 'people'],
  staleTime: 5 * 60_000,
  queryFn: async () => {
    const { data, error } = await supabase.rpc('repair_people')
    fail(error)
    return data as { id: string; name: string; approves: boolean }[]
  },
})

/** One database action, its refusal in the database's own plain words. */
export async function act(supabase: Supabase, name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args)
  fail(error)
  return data
}

// ── Photos and videos ────────────────────────────────────────────────────────

export type Pick = { key: string; file: File; url: string; video: boolean; path?: string }

/** Chosen files, not sent yet. What was uploaded before a failure is not uploaded twice. */
export function usePicks() {
  const [picks, setPicks] = useState<Pick[]>([])
  const [problem, setProblem] = useState('')
  const all = useRef<Pick[]>([])
  useEffect(() => { all.current = picks }, [picks])
  useEffect(() => () => all.current.forEach(p => URL.revokeObjectURL(p.url)), [])

  return {
    picks, problem,
    add(files: File[]) {
      const bad: string[] = []
      const good: Pick[] = []
      for (const file of files) {
        const kind = fileKind(file)
        if (typeof kind === 'string') bad.push(kind)
        else good.push({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file), video: kind.video })
      }
      setProblem(bad.join(' '))
      setPicks(was => [...was, ...good])
    },
    remove: (key: string) => setPicks(was => was.filter(p => p.key !== key)),
    clear: () => { setPicks([]); setProblem('') },
  }
}

/** XMLHttpRequest because fetch cannot say how much of a 50 MB video has gone. */
function put(url: string, body: Blob, type: string, onPart: (part: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', url)
    x.setRequestHeader('Content-Type', type)
    x.upload.onprogress = e => { if (e.lengthComputable) onPart(e.loaded / e.total) }
    x.onload = () => x.status < 300 ? resolve() : reject(new Error('refused'))
    x.onerror = () => reject(new Error('network'))
    x.send(body)
  })
}

/** Uploads what is not up yet and returns every path, in order. Stops at the first failure: nothing is half sent. */
export async function uploadPicks(supabase: Supabase, picks: Pick[], onProgress: (text: string) => void): Promise<string[]> {
  if (!picks.length) return []
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Please sign in again.')
  for (const [n, p] of picks.entries()) {
    if (p.path) continue
    const say = (part: number) => onProgress(`Uploading ${n + 1} of ${picks.length}, ${Math.round(part * 100)}%`)
    say(0)
    const kind = fileKind(p.file)
    if (typeof kind === 'string') throw new Error(kind)
    const body = kind.video ? p.file : await toJpeg(p.file, 0.86, 2000).catch(() => {
      throw new Error(`${p.file.name} could not be read. Use a JPG or PNG photo.`)
    })
    const path = `${session.user.id}/${crypto.randomUUID()}.${kind.ext}`
    const link = await supabase.storage.from(REPAIR_BUCKET).createSignedUploadUrl(path)
    if (link.error) throw new Error('The upload could not start. Try again.')
    await put(link.data.signedUrl, body, kind.type, say).catch(() => {
      throw new Error(`${p.file.name} did not upload. Check the internet and try again; nothing you wrote is lost.`)
    })
    p.path = path
  }
  onProgress('Saving…')
  return picks.map(p => p.path!)
}

// ── A form or photo on top of the page ───────────────────────────────────────

/** Kept in the address, so the phone's Back closes only the form or photo and the page stays. */
export function useLayer(name: string) {
  const params = useSearchParams()
  const pathname = usePathname()
  const pushed = useRef(false)
  const address = (value: string | null) => {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(name, value)
    else next.delete(name)
    return next.size ? `${pathname}?${next}` : pathname
  }
  return {
    value: params.get(name),
    open(value: string) { pushed.current = true; window.history.pushState(null, '', address(value)) },
    /** The same layer, another photo: Back still closes it in one step. */
    swap(value: string) { window.history.replaceState(null, '', address(value)) },
    close() {
      if (pushed.current) { pushed.current = false; window.history.back() }
      else window.history.replaceState(null, '', address(null))
    },
  }
}

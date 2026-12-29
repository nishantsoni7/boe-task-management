'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { profileQueryOptions } from '@/hooks/queries/useProfile'
import { fetchAllRows } from '@/lib/supabasePaging'
import { toJpeg } from '@/lib/inventory/images'
import { PORTFOLIO_BUCKET, coverOf, type Photo, type Project } from '@/lib/portfolio/portfolio'
import type { UserProfile } from '@/lib/types'

const KEY = 'portfolio'

/** The signed-in person, the client, and which buttons to show. The database re-checks every write. */
export function usePortfolio() {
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
    queryKey: [KEY, 'access'],
    queryFn: async () => {
      const [create, edit] = await Promise.all(['create', 'edit'].map(p_action => supabase.rpc('portfolio_can', { p_action })))
      return { canCreate: create.data === true, canEdit: edit.data === true }
    },
  })

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }, [supabase, router])

  return { supabase, profile, canCreate: false, canEdit: false, ...access.data, signOut }
}

export type Supabase = ReturnType<typeof createClient>

/** Short-lived links for private photos, by path. */
async function signed(supabase: Supabase, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data, error } = await supabase.storage.from(PORTFOLIO_BUCKET).createSignedUrls(paths, 3600)
  if (error) throw new Error(error.message)
  return Object.fromEntries(data.map((d: { path: string | null; signedUrl: string }) => [d.path, d.signedUrl]))
}

const COLUMNS = 'id,name,city,category,year,order_number,client_allows,showcase,on_website,notes,portfolio_photos(id,kind,path,created_at)'

export function useProjects(supabase: Supabase, removed = false) {
  return useQuery({
    queryKey: [KEY, 'list', removed],
    staleTime: 60_000,
    queryFn: async () => {
      const result = await fetchAllRows<Project>((from, to) => {
        const query = supabase.from('portfolio_projects').select(COLUMNS)
        return (removed ? query.not('removed_at', 'is', null) : query.is('removed_at', null))
          .order('created_at', { ascending: false }).order('id').range(from, to)
      })
      if (!result.ok) throw new Error(result.error)
      const urls = await signed(supabase, result.rows.map(p => coverOf(p)?.path).filter((x): x is string => !!x))
      return { projects: result.rows, urls }
    },
  })
}

export function useProject(supabase: Supabase, id: string) {
  return useQuery({
    queryKey: [KEY, 'one', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('portfolio_projects')
        .select(COLUMNS).eq('id', id).is('removed_at', null).maybeSingle()
      if (error) throw new Error(error.message)
      const project = data as Project | null
      const urls = await signed(supabase, project?.portfolio_photos.map(p => p.path) ?? [])
      return { project, urls }
    },
  })
}

export const useRefresh = () => {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: [KEY] }), [queryClient])
}

export async function addPhoto(supabase: Supabase, projectId: string, kind: Photo['kind'], file: File) {
  const jpeg = await toJpeg(file, 0.86, 2000).catch(() => {
    throw new Error(`${file.name} could not be read. Use a JPG or PNG photo.`)
  })
  const path = `${projectId}/${crypto.randomUUID()}.jpg`
  const bucket = supabase.storage.from(PORTFOLIO_BUCKET)
  const up = await bucket.upload(path, jpeg, { contentType: 'image/jpeg' })
  if (up.error) throw new Error(up.error.message)
  const { error } = await supabase.from('portfolio_photos').insert({ project_id: projectId, kind, path })
  if (error) {
    await bucket.remove([path])
    throw new Error(error.message)
  }
}

/** One after another, so a bad file does not stop the rest. Returns what failed. */
export async function addPhotos(
  supabase: Supabase, projectId: string, kind: Photo['kind'], files: File[], onProgress: (text: string) => void,
): Promise<string[]> {
  const failed: string[] = []
  for (const [i, file] of files.entries()) {
    onProgress(`Uploading ${i + 1} of ${files.length}…`)
    await addPhoto(supabase, projectId, kind, file).catch((err: Error) => failed.push(err.message))
  }
  return failed
}

export async function removePhotos(supabase: Supabase, photos: Photo[]) {
  // The rows first: a leftover object is invisible, a row without its object is a broken picture.
  const { error } = await supabase.from('portfolio_photos').delete().in('id', photos.map(p => p.id))
  if (error) throw new Error(error.message)
  await supabase.storage.from(PORTFOLIO_BUCKET).remove(photos.map(p => p.path))
}

/** The same change on many projects. Row-level security decides whether it is allowed. */
export async function updateProjects(supabase: Supabase, ids: string[], patch: Record<string, unknown>) {
  // 100 at a time: the ids travel in the address of the request.
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from('portfolio_projects').update(patch).in('id', ids.slice(i, i + 100))
    if (error) throw new Error(error.message)
  }
}

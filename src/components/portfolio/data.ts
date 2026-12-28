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

type Supabase = ReturnType<typeof createClient>

/** Short-lived links for private photos, by path. */
async function signed(supabase: Supabase, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data, error } = await supabase.storage.from(PORTFOLIO_BUCKET).createSignedUrls(paths, 3600)
  if (error) throw new Error(error.message)
  return Object.fromEntries(data.map((d: { path: string | null; signedUrl: string }) => [d.path, d.signedUrl]))
}

const COLUMNS = 'id,name,city,category,year,order_number,client_allows,showcase,on_website,notes,portfolio_photos(id,kind,path,created_at)'

export function useProjects(supabase: Supabase) {
  return useQuery({
    queryKey: [KEY, 'list'],
    staleTime: 60_000,
    queryFn: async () => {
      const result = await fetchAllRows<Project>((from, to) => supabase.from('portfolio_projects')
        .select(COLUMNS).is('removed_at', null).order('created_at', { ascending: false }).order('id').range(from, to))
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

export async function removePhoto(supabase: Supabase, photo: Photo) {
  // The row first: a leftover object is invisible, a row without its object is a broken picture.
  const { error } = await supabase.from('portfolio_photos').delete().eq('id', photo.id)
  if (error) throw new Error(error.message)
  await supabase.storage.from(PORTFOLIO_BUCKET).remove([photo.path])
}

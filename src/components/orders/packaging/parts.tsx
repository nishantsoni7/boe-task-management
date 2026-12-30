'use client'

import { useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { OrdersLayout } from '@/components/layout/OrdersLayout'
import { usePermissionContext } from '@/hooks/queries/usePermissionContext'
import { KIND_LABEL, type PackagingKind } from '@/lib/orders/packaging'
import { signPictures } from './api'
import s from './packaging.module.css'

export function PackagingShell({ title, subtitle, onRefresh, children }: { title: string; subtitle: string; onRefresh: () => Promise<unknown>; children: React.ReactNode }) {
  const { profile } = usePermissionContext()
  const router = useRouter()
  return (
    <OrdersLayout profile={profile} title={title} subtitle={subtitle} onSignOut={async () => { await createClient().auth.signOut(); router.replace('/login') }} onRefresh={async () => { await onRefresh() }}>
      <div className={s.wrap}>{children}</div>
    </OrdersLayout>
  )
}

export const KindPill = ({ kind }: { kind: PackagingKind }) => <span className={`${s.pill} ${s[kind]}`}>{KIND_LABEL[kind]}</span>

export function usePictures(lines: readonly { image_path: string | null }[]) {
  const paths = useMemo(() => lines.flatMap(l => (l.image_path ? [l.image_path] : [])), [lines])
  const q = useQuery({ queryKey: ['order-packaging-pictures', paths], enabled: paths.length > 0, staleTime: 45 * 60_000, queryFn: () => signPictures(paths) })
  return q.data ?? {}
}

export function Picture({ url }: { url: string | undefined }) {
  // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
  return url ? <img src={url} alt="" className={s.pic} loading="lazy" /> : <span className={s.pic} aria-hidden="true" />
}

export function ReadError({ error, retry }: { error: Error; retry: () => void }) {
  return <div role="alert" className={s.error}>{error.message} <button type="button" className="boe-btn boe-btn-ghost" onClick={retry}>Try again</button></div>
}

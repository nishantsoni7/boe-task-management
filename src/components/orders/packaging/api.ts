import { createClient } from '@/lib/supabase/client'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import type { PackagingData, PackagingLine, PackagingOrder } from '@/lib/orders/packaging'

export const packagingKey = (submissionId: string) => ['order-packaging', submissionId] as const
export const packagingListKey = ['order-packaging-list'] as const

function fail(message: string): never {
  throw new Error(/PACKAGING_FORBIDDEN/.test(message) ? 'You do not have access to this packaging.' : 'The packaging details could not be read or saved.')
}

export async function readPackaging(submissionId: string): Promise<PackagingData> {
  const { data, error } = await createClient().rpc('order_packaging_read', { p_submission_id: submissionId })
  if (error) fail(error.message)
  if (!data || (data as { found?: boolean }).found === false) throw new Error('That PI was not found.')
  return data as PackagingData
}

export async function readPackagingList(): Promise<PackagingOrder[]> {
  const { data, error } = await createClient().rpc('order_packaging_list')
  if (error) fail(error.message)
  return (data ?? []) as PackagingOrder[]
}

export type PackagingChange = Pick<PackagingLine, 'key' | 'packaging' | 'carton_charged'>

export async function savePackaging(submissionId: string, changes: PackagingChange[]): Promise<void> {
  const { error } = await createClient().rpc('order_packaging_set', { p_submission_id: submissionId, p_changes: changes })
  if (error) fail(error.message)
}

export async function signPictures(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {}
  const { data } = await createClient().storage.from(ORDER_FILES_BUCKET).createSignedUrls(paths, 3600)
  return Object.fromEntries((data ?? []).flatMap((d: { path: string | null; signedUrl: string }) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])))
}

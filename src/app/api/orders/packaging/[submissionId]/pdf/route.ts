// GET /api/orders/packaging/{submissionId}/pdf — the packing list, read AS THE CALLER through
// order_packaging_read (which decides who may see the PI), pictures from their own storage access.
// No service role, nothing stored.

import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'

import { createClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/orders/submissionPayload'
import { ORDER_FILES_BUCKET } from '@/lib/orders/draftsView'
import type { PackagingData } from '@/lib/orders/packaging'
import { renderPackagingPdf } from '@/lib/orders/packagingPdf'

export const runtime = 'nodejs'

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: code, message }, { status })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ submissionId: string }> }) {
  const { submissionId } = await params
  if (!isUuid(submissionId)) return fail(400, 'BAD_REQUEST', 'A PI is required.')
  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return fail(401, 'UNAUTHORIZED', 'Please sign in again.')

  const read = await authClient.rpc('order_packaging_read', { p_submission_id: submissionId })
  if (read.error) {
    return read.error.code === '42501'
      ? fail(403, 'FORBIDDEN', 'You do not have access to this packaging.')
      : fail(500, 'PACKAGING_UNREADABLE', 'The packaging could not be read.')
  }
  const data = read.data as PackagingData & { found?: boolean }
  if (!data?.found) return fail(404, 'NOT_FOUND', 'That PI was not found.')

  // A picture that cannot be read or converted leaves its box empty; the list still prints.
  const pictures = new Map<string, Buffer>()
  const paths = [...new Set(data.lines.flatMap(l => (l.image_path ? [l.image_path] : [])))]
  for (let i = 0; i < paths.length; i += 6) {
    await Promise.all(paths.slice(i, i + 6).map(async path => {
      try {
        const { data: blob } = await authClient.storage.from(ORDER_FILES_BUCKET).download(path)
        if (!blob) return
        pictures.set(path, await sharp(Buffer.from(await blob.arrayBuffer()))
          .resize(200, 160, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 75 }).toBuffer())
      } catch { /* empty box */ }
    }))
  }

  const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }).replace(/\//g, '-')
  const pdf = await renderPackagingPdf(data, pictures, today)
  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="Packing list.pdf"',
      'Cache-Control': 'private, no-store',
    },
  })
}

import { NextResponse } from 'next/server'
import { guidePictures, guideStorageFolder } from '@/lib/guides/guides'
import { authorizeGuide, guideFail } from '@/lib/guides/serverAccess'

// GET /api/guides/[guide] — short-lived links to a guide's pictures, as { files: { "<file>": "<signed link>" } }.
//
// The guide's words are in the code; its screenshots are private files. The page asks once, then the browser loads each
// picture straight from storage with its link, so a long guide costs one access check, not one per picture.
// A picture that has no stored file is simply left out of the answer, and the page shows its words without it.

const LINK_SECONDS = 2 * 60 * 60

export async function GET(_req: Request, { params }: { params: Promise<{ guide: string }> }) {
  const access = await authorizeGuide((await params).guide)
  if (!access.ok) return access.response

  const folder = guideStorageFolder(access.guide.key)
  const files = guidePictures(access.guide).map(p => p.file)
  const signed = await access.storage.createSignedUrls(files.map(f => `${folder}/${f}`), LINK_SECONDS)
  if (signed.error || !signed.data) {
    console.error('[guides] signing failed:', signed.error?.message ?? 'no data')
    return guideFail(502, 'The pictures could not be loaded. Please try again.')
  }

  const out: Record<string, string> = {}
  for (const row of signed.data) {
    const file = row.path?.slice(folder.length + 1)
    if (file && row.signedUrl && !row.error) out[file] = row.signedUrl
  }
  return NextResponse.json({ files: out }, { headers: { 'Cache-Control': 'private, no-store' } })
}

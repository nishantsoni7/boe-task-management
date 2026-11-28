import { NextResponse } from 'next/server'
import { guidePdfStoragePath } from '@/lib/guides/guides'
import { authorizeGuide, guideFail } from '@/lib/guides/serverAccess'

// GET /api/guides/[guide]/pdf — the guide as a PDF download.
//
// A plain link on the guide page points here, so the session cookie is the credential and the download is an ordinary
// navigation that behaves the same on a phone. The PDFs are about 5 MB, more than a function may send back, so this does not
// stream the bytes: after the access check it answers with a 60-second storage link that carries the download name, and
// the browser saves the file from storage. The saved name is the guide's `pdfName`; the folder is the browser's own.

export async function GET(_req: Request, { params }: { params: Promise<{ guide: string }> }) {
  const access = await authorizeGuide((await params).guide)
  if (!access.ok) return access.response

  const signed = await access.storage.createSignedUrl(guidePdfStoragePath(access.guide.key), 60, { download: access.guide.pdfName })
  if (signed.error || !signed.data) {
    console.error('[guides] pdf signing failed:', signed.error?.message ?? 'no data')
    return guideFail(502, 'The PDF could not be loaded. Please try again, or report it if it keeps happening.')
  }
  return NextResponse.redirect(signed.data.signedUrl, { status: 302, headers: { 'Cache-Control': 'private, no-store' } })
}

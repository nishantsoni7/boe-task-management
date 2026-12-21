import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { createClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/orders/submissionPayload'
import { errorText, fetchQuotation, setStatus } from '@/lib/quotations/api'
import { conversionProblems } from '@/lib/quotations/piWorkbook'
import { EXTRA_EDGE_PX, makePiDraft, type ShrinkPicture } from '@/lib/quotations/toPiDraft'
import { processDraftFor } from '@/app/api/orders/import/process-draft/route'
import { carryChoicesToPi } from '@/lib/quotations/choicesToPi'

// "Make PI draft" from a lead's quotation, ON THE SERVER (2026-12-09, owner: the bigger speed change).
//
// The same steps the browser ran, next to the database: read the quotation, collect its pictures, build the PI
// workbook, create the draft, store the workbook under it, then process-draft's own checks, lease, parse and save
// (processDraftFor), then link the quotation. Everything runs with the CALLER'S session (createClient reads their
// cookies), so the quotation functions, the storage policies and Orders' permission checks decide exactly as before;
// this route holds no privilege of its own. The workbook is still made and stored: Submit and the Order's Excel need it.
//
// Answers: 200 { submissionId, draftReference, linkError, extrasLeftOut, existed }; 409 { error: 'CHANGED' } when the
// quotation can no longer become a PI (the pop-up reads it again); otherwise { message } for the person to read.

export const runtime = 'nodejs'
export const maxDuration = 60

/** An extra picture (swatch, drawing) at the size the browser used to make it: 800 px on its long edge, JPEG, white behind. */
const shrink: ShrinkPicture = async picture => new Uint8Array(
  await sharp(Buffer.from(await picture.arrayBuffer()))
    .rotate()
    .resize(EXTRA_EDGE_PX, EXTRA_EDGE_PX, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer(),
)

const say = (status: number, message: string) => NextResponse.json({ message }, { status })

export async function POST(req: NextRequest) {
  const s = await createClient()
  const { data: { user } } = await s.auth.getUser()
  if (!user) return say(401, 'Please sign in again.')

  const body = await req.json().catch(() => null) as { quotationId?: unknown } | null
  const quotationId = typeof body?.quotationId === 'string' ? body.quotationId : ''
  if (!isUuid(quotationId)) return say(400, 'Pick the quotation the client accepted.')

  try {
    // The saved copy as it is at the press, not as it was when the pop-up opened.
    const q = await fetchQuotation(s as never, quotationId)
    if (q.pi) return NextResponse.json({ submissionId: q.pi.id, draftReference: q.pi.draft_reference, linkError: null, extrasLeftOut: 0, existed: true })
    if (q.status === 'confirmed' || !q.may_edit || conversionProblems(q.areas, q.lines).length > 0) {
      return NextResponse.json({ error: 'CHANGED' }, { status: 409 })
    }
    // The database confirms only a Sent or Negotiating quotation. Moved while the pictures load; makePiDraft waits for it.
    const ready = q.status === 'draft' ? setStatus(s as never, q.id, 'negotiating') : null
    ready?.catch(() => {}) // makePiDraft reads its failure; this only keeps an early one from being reported as unhandled
    const made = await makePiDraft(s, q, {
      ready, shrink,
      process: (submissionId, sourceWorkbookPath) => processDraftFor(user.id, { submissionId, sourceWorkbookPath }),
    })
    // The client choices go onto the PI's Approvals tab (fabric selection step 3); a product that does not carry in full is only reported.
    const choicesLeftOut = await carryChoicesToPi(s as never, q.lines, made.submissionId).catch(() => -1)
    return NextResponse.json({ ...made, choicesLeftOut, existed: false })
  } catch (e) {
    // Fixed wording from makePiDraft and the quotation functions only; nothing about the PI's content is logged or returned.
    return say(500, errorText(e))
  }
}

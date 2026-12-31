import { NextRequest } from 'next/server'
import { POST } from './route'

/**
 * Tells Sales a revised PI was approved, from the server route that approved it, so a closed tab cannot lose it.
 * Not a database trigger like the other PI notices (20271099000000): it names the approver's new prices, which are
 * saved after the approval commits. The browser's own copy is skipped by the route's 2-minute rule.
 * Never throws: the approval already stands.
 */
export async function tellRevisionApproved(req: NextRequest, submissionId: string): Promise<void> {
  try {
    const res = await POST(new NextRequest(new URL('/api/orders/submissions/notify', req.nextUrl.origin), {
      method: 'POST', body: JSON.stringify({ event: 'pi_revision_approved', submissionId }),
    }))
    if (!res.ok) console.error('[tellRevisionApproved] not delivered', { status: res.status, submissionId })
  } catch (error) {
    console.error('[tellRevisionApproved] failed', error)
  }
}

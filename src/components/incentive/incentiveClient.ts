// The browser side of the Incentives screens: plain fetches of /api/incentives/*, with the server's own sentence
// as the error text. Nothing here knows a rule; the server works everything out.
import type { MonthView } from '@/lib/incentive/monthView'
import type { PreviewAnswer } from '@/lib/incentive/api'

export const incentiveKeys = {
  month: (month: string) => ['incentive', 'month', month] as const,
}

async function readError(res: Response): Promise<Error> {
  try {
    const body = (await res.json()) as { message?: string }
    return new Error(body.message || 'Something went wrong. Please try again.')
  } catch {
    return new Error('Something went wrong. Please try again.')
  }
}

export async function fetchMonthView(month: string): Promise<MonthView> {
  const res = await fetch(`/api/incentives/month?month=${encodeURIComponent(month)}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as MonthView
}

export type NoteInput = { clientKind: string | null; clientRepeat: 'new' | 'repeat' | null; assistedBy: string | null; submit: boolean }

export async function saveNote(orderId: string, input: NoteInput): Promise<{ status: string }> {
  const res = await fetch(`/api/incentives/orders/${orderId}/note`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as { status: string }
}

export async function fetchPreview(orderId: string, month: string, clientKind: string, clientRepeat: 'new' | 'repeat'): Promise<PreviewAnswer> {
  const res = await fetch(`/api/incentives/orders/${orderId}/preview`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ month, clientKind, clientRepeat }),
  })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as PreviewAnswer
}

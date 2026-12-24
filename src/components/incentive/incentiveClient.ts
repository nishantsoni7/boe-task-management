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

// ── approvals and help (piece 3b) ───────────────────────────────────────────────────────────────
import type { ApprovalRow } from '@/lib/incentive/approvalsView'
import type { Adjust, CleanResult, HelpRead } from '@/lib/incentive/approvalsApi'

export const incentiveMeKey = ['incentive', 'me'] as const
export const incentiveApprovalsKey = ['incentive', 'approvals'] as const
export const incentiveHelpKey = ['incentive', 'help'] as const
export const incentivePodKey = (month: string) => ['incentive', 'pod', month] as const
export const incentiveMemberKey = (userId: string, month: string) => ['incentive', 'pod', userId, month] as const

export type MeAnswer = { canApprove: boolean; approvalsWaiting: number; isSenior: boolean; helpWaiting: number }

export async function fetchMe(): Promise<MeAnswer> {
  const res = await fetch('/api/incentives/me', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as MeAnswer
}

export async function fetchApprovals(): Promise<ApprovalRow[]> {
  const res = await fetch('/api/incentives/approvals', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return ((await res.json()) as { rows: ApprovalRow[] }).rows
}

export async function decideNote(orderId: string, input: { approve: boolean; note?: string; adjust?: Adjust }): Promise<{ status: string }> {
  const res = await fetch(`/api/incentives/orders/${orderId}/decision`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as { status: string }
}

export async function approveCleanOrders(orderIds: string[]): Promise<CleanResult[]> {
  const res = await fetch('/api/incentives/approvals/approve-clean', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderIds }),
  })
  if (!res.ok) throw await readError(res)
  return ((await res.json()) as { results: CleanResult[] }).results
}

export async function fetchHelp(): Promise<HelpRead> {
  const res = await fetch('/api/incentives/help', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as HelpRead
}

// ── the senior's pod (piece 3c-A) ───────────────────────────────────────────────────────────────
import type { MemberMonth, PodOverview } from '@/lib/incentive/podView'

export async function fetchPod(month: string): Promise<PodOverview> {
  const res = await fetch(`/api/incentives/pod?month=${encodeURIComponent(month)}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as PodOverview
}

export async function fetchMember(userId: string, month: string): Promise<MemberMonth> {
  const res = await fetch(`/api/incentives/pod/${userId}?month=${encodeURIComponent(month)}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as MemberMonth
}

// ── the team and pods (piece 3d) ────────────────────────────────────────────────────────────────
import type { BoardSave, PodBoard } from '@/lib/incentive/podBoard'
import type { TeamView } from '@/lib/incentive/team'

export const incentiveTeamKey = ['incentive', 'team'] as const

export async function fetchTeam(): Promise<TeamView> {
  const res = await fetch('/api/incentives/team', { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as TeamView
}

export const incentiveBoardKey = (month: string) => ['incentive', 'team', 'board', month] as const

/** The Sales pods board; an empty month is this month. */
export async function fetchBoard(month: string): Promise<PodBoard> {
  const res = await fetch(`/api/incentives/team/pods${month ? `?month=${month}` : ''}`, { cache: 'no-store' })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as PodBoard
}

async function postTeam(path: string, body: Record<string, unknown>): Promise<void> {
  const res = await fetch(`/api/incentives/team/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw await readError(res)
}

export const saveProfileRequest = (body: { userId: string; role: 'senior' | 'junior'; active: boolean; structureOverride: string | null; overrideReason: string | null }) => postTeam('profile', body)
export const saveBoardRequest = (body: BoardSave) => postTeam('pods', body)
export const addTargetRequest = (body: { userId: string; amountPaise: number; from: string; reason: string }) => postTeam('target', { action: 'add', ...body })
export const endTargetRequest = (body: { userId: string; targetId: string; from: string }) => postTeam('target', { action: 'end', ...body })

export async function answerHelpRequest(orderId: string, confirm: boolean): Promise<{ response: string }> {
  const res = await fetch(`/api/incentives/orders/${orderId}/help`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm }),
  })
  if (!res.ok) throw await readError(res)
  return (await res.json()) as { response: string }
}

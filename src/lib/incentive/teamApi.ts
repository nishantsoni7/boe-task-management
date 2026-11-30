/**
 * The server side of the Team and pods screen (piece 3d). Everything runs AS THE SIGNED-IN PERSON through the database
 * doors (which read auth.uid() and require incentives.manage); nothing here widens who may do what. The checks in this
 * file only turn a bad request into a plain sentence BEFORE it reaches the door; the doors refuse the same things again.
 * Kept apart from the route files so a test can hand it a fake client.
 */
import { mapIncentiveError, toFact, type Failure, type RpcClient } from './api'
import { MONTH_RE, shiftMonth } from './format'
import type { IncentiveConfig } from './monthView'
import { buildTeamView, targetCollides, type TeamPersonRow, type TeamView } from './team'

type Fail = { ok: false; failure: Failure }
export type Done = { ok: true } | Fail

const refuse = (message: string): Fail => ({ ok: false, failure: { status: 422, code: 'REFUSED', message } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The screen's one read. `today` is the IST date ("2026-11-30"): this month and the next are worked out from it. */
export async function loadTeam(client: RpcClient, today: string): Promise<{ ok: true; view: TeamView } | Fail> {
  const month = today.slice(0, 7)
  const nextMonth = shiftMonth(month, 1)
  const [people, config, nextConfig, facts] = await Promise.all([
    client.rpc('incentive_team_people'),
    client.rpc('incentive_config_read', { p_month: month }),
    client.rpc('incentive_config_read', { p_month: nextMonth }),
    client.rpc('incentive_order_facts', { p_month: month }),
  ])
  // The people list is manage-only: this is the door that says no to everybody else.
  if (people.error) return { ok: false, failure: mapIncentiveError(people.error) }
  if (config.error) return { ok: false, failure: mapIncentiveError(config.error) }
  // Sales need view or view_all: a manager without them still gets the screen, without the sales columns.
  if (facts.error && mapIncentiveError(facts.error).status !== 403) return { ok: false, failure: mapIncentiveError(facts.error) }
  return {
    ok: true,
    view: buildTeamView({
      month,
      nextMonth,
      config: config.data as IncentiveConfig,
      nextConfig: nextConfig.error ? null : (nextConfig.data as IncentiveConfig),
      people: (people.data ?? []) as TeamPersonRow[],
      facts: facts.error ? null : ((facts.data ?? []) as Record<string, unknown>[]).map(toFact),
    }),
  }
}

// ── a person's place on the scheme ──────────────────────────────────────────────────────────────
export type ProfileInput = {
  userId: string
  role: 'senior' | 'junior'
  active: boolean
  structureOverride: string | null
  overrideReason: string | null
}

export function checkProfile(input: ProfileInput): string | null {
  if (!UUID.test(input.userId)) return 'That is not a person.'
  if (input.role !== 'senior' && input.role !== 'junior') return 'Choose senior or junior.'
  const name = input.structureOverride?.trim() || null
  const reason = input.overrideReason?.trim() || null
  if ((name == null) !== (reason == null)) return 'A structure override needs a reason, and a reason needs an override.'
  if (name != null && !/^[A-Za-z0-9_]{1,40}$/.test(name)) return 'A structure name is letters, digits and underscores, up to 40.'
  if (reason != null && reason.length < 3) return 'Say why in a few words.'
  return null
}

export async function saveProfile(client: RpcClient, input: ProfileInput): Promise<Done> {
  const problem = checkProfile(input)
  if (problem) return refuse(problem)
  const { error } = await client.rpc('incentive_profile_save', {
    p_user: input.userId,
    p_role: input.role,
    p_structure_override: input.structureOverride?.trim() || null,
    p_override_reason: input.overrideReason?.trim() || null,
    p_active: input.active,
  })
  return error ? { ok: false, failure: mapIncentiveError(error) } : { ok: true }
}

// ── pods ────────────────────────────────────────────────────────────────────────────────────────
export type PodInput = { podId: string | null; name: string; seniorId: string; juniorIds: string[]; from: string }

export function checkPod(input: PodInput, thisMonth: string): string | null {
  if (input.podId != null && !UUID.test(input.podId)) return 'That is not a pod.'
  const name = input.name.trim()
  if (name.length < 1 || name.length > 80) return 'Give the pod a name of up to 80 characters.'
  if (!UUID.test(input.seniorId)) return 'Choose the senior.'
  if (!input.juniorIds.length) return 'A pod needs at least one junior.'
  if (input.juniorIds.length > 100 || input.juniorIds.some(id => !UUID.test(id))) return 'Those juniors are not valid.'
  if (new Set(input.juniorIds).size !== input.juniorIds.length) return 'A junior is listed twice.'
  if (input.juniorIds.includes(input.seniorId)) return 'The senior cannot be in their own pod.'
  if (!MONTH_RE.test(input.from)) return 'Months are written like 2026-12.'
  if (input.from < thisMonth) return 'A change can start this month or later; past months stay as they were.'
  return null
}

export async function savePod(client: RpcClient, input: PodInput, thisMonth: string): Promise<{ ok: true; podId: string } | Fail> {
  const problem = checkPod(input, thisMonth)
  if (problem) return refuse(problem)
  const { data, error } = await client.rpc('incentive_pod_change_from', {
    p_id: input.podId,
    p_name: input.name.trim(),
    p_senior: input.seniorId,
    p_juniors: input.juniorIds,
    p_from: input.from,
  })
  return error ? { ok: false, failure: mapIncentiveError(error) } : { ok: true, podId: String(data) }
}

export async function endPod(client: RpcClient, podId: string, from: string, thisMonth: string): Promise<Done> {
  if (!UUID.test(podId)) return refuse('That is not a pod.')
  if (!MONTH_RE.test(from)) return refuse('Months are written like 2026-12.')
  if (from < thisMonth) return refuse('A pod can stop from this month or later; past months stay as they were.')
  const { error } = await client.rpc('incentive_pod_end', { p_id: podId, p_from: from })
  return error ? { ok: false, failure: mapIncentiveError(error) } : { ok: true }
}

// ── custom targets ──────────────────────────────────────────────────────────────────────────────
/** The most a custom target can be, in paise (a sanity bound for a typing slip, not a rule). */
export const MAX_TARGET_PAISE = 100_000_000_000_00

async function windowsOf(client: RpcClient, userId: string, month: string) {
  const { data, error } = await client.rpc('incentive_config_read', { p_month: month })
  if (error) return { error: mapIncentiveError(error), windows: [] as IncentiveConfig['custom_targets'] }
  const config = data as IncentiveConfig
  return { error: null, windows: (config.custom_targets ?? []).filter(t => t.user_id === userId) }
}

export type TargetAdd = { userId: string; amountPaise: number; from: string; reason: string }

export async function addTarget(client: RpcClient, input: TargetAdd, thisMonth: string): Promise<Done> {
  if (!UUID.test(input.userId)) return refuse('That is not a person.')
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise < 0 || input.amountPaise > MAX_TARGET_PAISE) return refuse('Enter the target in rupees, 0 or more.')
  if (!MONTH_RE.test(input.from)) return refuse('Months are written like 2026-12.')
  if (input.from < thisMonth) return refuse('A target can start this month or later; past months stay as they were.')
  const reason = input.reason.trim()
  if (reason.length < 3 || reason.length > 300) return refuse('Say why in a few words.')
  const read = await windowsOf(client, input.userId, thisMonth)
  if (read.error) return { ok: false, failure: read.error }
  const clash = targetCollides(read.windows.map(w => ({ id: w.id, amountPaise: Number(w.amount_paise), fromMonth: w.from_month, toMonth: w.to_month })), input.from)
  if (clash) return refuse(`This person already has a target that runs from ${clash.fromMonth}${clash.toMonth ? ` to ${clash.toMonth}` : ' with no end'}. End it first, from the month the new one should take over.`)
  const { error } = await client.rpc('incentive_custom_target_save', {
    p_id: null, p_user: input.userId, p_amount_paise: input.amountPaise, p_from: input.from, p_to: null, p_reason: reason,
  })
  return error ? { ok: false, failure: mapIncentiveError(error) } : { ok: true }
}

export type TargetEnd = { userId: string; targetId: string; from: string }

/** A target stops from `from` (it keeps its past). The door keeps the old text in the audit trail. */
export async function endTarget(client: RpcClient, input: TargetEnd, thisMonth: string): Promise<Done> {
  if (!UUID.test(input.userId) || !UUID.test(input.targetId)) return refuse('That is not a target.')
  if (!MONTH_RE.test(input.from)) return refuse('Months are written like 2026-12.')
  if (input.from < thisMonth) return refuse('A target can stop from this month or later; past months stay as they were.')
  const read = await windowsOf(client, input.userId, thisMonth)
  if (read.error) return { ok: false, failure: read.error }
  const target = read.windows.find(w => w.id === input.targetId)
  if (!target) return { ok: false, failure: { status: 404, code: 'NOT_FOUND', message: 'That target was not found.' } }
  if (target.to_month != null && target.to_month < input.from) return refuse('That target has already ended before then.')
  const last = shiftMonth(input.from, -1)
  if (last < target.from_month) return refuse('That target has not started yet, so it cannot be ended here.')
  const { error } = await client.rpc('incentive_custom_target_save', {
    p_id: target.id, p_user: input.userId, p_amount_paise: Number(target.amount_paise), p_from: target.from_month, p_to: last,
    p_reason: `Ended from ${input.from}`,
  })
  return error ? { ok: false, failure: mapIncentiveError(error) } : { ok: true }
}

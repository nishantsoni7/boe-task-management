/**
 * The Team and pods screen's view (piece 3d): who is on the scheme, who leads which pod, and who cannot be worked out
 * yet. Pure: the database reads go in, one plain object comes out. The pod and role RULES are in the database doors
 * (incentive_pod_change_from, incentive_pod_end, incentive_profile_save); this only arranges what they return.
 *
 * Who sees this: the `manage` doors refuse everybody else, so a person without it never gets a view. The month's sales
 * and band are shown only when the reader also lets the caller see everybody's orders (view_all); without it the rows
 * say so instead of showing blanks that look like zero.
 */
import { countOrders, type PodOrderCounts } from './podView'
import { buildMonthView, type ConfigPod, type IncentiveConfig } from './monthView'
import type { IncentiveOrderFact } from './orderFacts'

/** One row of incentive_team_people(). */
export type TeamPersonRow = {
  user_id: string
  full_name: string | null
  employee_code: string | null
  joining_date: string | null
  exit_date: string | null
  is_active: boolean
  on_scheme: boolean
  scheme_role: 'senior' | 'junior' | null
  scheme_active: boolean | null
}

export type TeamMonth =
  | { kind: 'worked_out'; targetPaise: number; targetUsedPaise: number; targetMet: boolean; salesPaise: number; bandId: string; orders: PodOrderCounts }
  | { kind: 'cannot'; reason: 'no_joining_date' | 'not_on_scheme' | 'engine' }
  /** Sales are not shown to this caller (no view_all), or the rules are not loaded for the month. */
  | { kind: 'not_shown' }

export type TeamTarget = { id: string; amountPaise: number; fromMonth: string; toMonth: string | null }

export type TeamRow = {
  userId: string
  name: string | null
  code: string | null
  joiningDate: string | null
  exitDate: string | null
  employeeActive: boolean
  onScheme: boolean
  role: 'senior' | 'junior' | null
  schemeActive: boolean
  structureOverride: string | null
  tenureYear: number | null
  targets: TeamTarget[]
  /** Leads, or sits in, a pod that is running this month or starts later: the database refuses to change their role or switch them off. */
  inPod: boolean
  month: TeamMonth
}

export type TeamPod = {
  id: string
  name: string
  seniorId: string
  seniorName: string | null
  effectiveFrom: string
  effectiveTo: string | null
  /** 'running' this month, or 'starts' in a later month. */
  status: 'running' | 'starts'
  juniors: { userId: string; name: string | null }[]
}

export type TeamProblem = { userId: string; name: string | null; reason: 'no_joining_date' }

export type TeamView = {
  month: string
  nextMonth: string
  rulesLoaded: boolean
  canSeeSales: boolean
  people: TeamRow[]
  pods: TeamPod[]
  problems: TeamProblem[]
}

const cents = (v: unknown): number => Number(v)

export function buildTeamView(input: {
  month: string
  nextMonth: string
  config: IncentiveConfig
  /** The pods in force next month: the ones that start then are not in this month's read. */
  nextConfig: IncentiveConfig | null
  people: TeamPersonRow[]
  /** The month's orders for everybody; null when the caller may not read them. */
  facts: IncentiveOrderFact[] | null
}): TeamView {
  const { month, nextMonth, config, nextConfig, people, facts } = input
  const profileOf = new Map(config.profiles.map(p => [p.user_id, p]))
  const nameOf = (id: string) => profileOf.get(id)?.full_name ?? people.find(p => p.user_id === id)?.full_name ?? null

  // Pods: those in force this month and those that start next month, once each.
  const podsById = new Map<string, ConfigPod>()
  for (const pod of [...(config.pods ?? []), ...(nextConfig?.pods ?? [])]) if (!podsById.has(pod.id)) podsById.set(pod.id, pod)
  const pods: TeamPod[] = [...podsById.values()]
    .map(pod => ({
      id: pod.id,
      name: pod.name,
      seniorId: pod.senior_id,
      seniorName: nameOf(pod.senior_id),
      effectiveFrom: pod.effective_from,
      effectiveTo: pod.effective_to,
      status: (pod.effective_from <= month ? 'running' : 'starts') as 'running' | 'starts',
      juniors: pod.juniors.map(id => ({ userId: id, name: nameOf(id) })).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '')),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.effectiveFrom.localeCompare(b.effectiveFrom))
  const inPod = new Set(pods.flatMap(p => [p.seniorId, ...p.juniors.map(j => j.userId)]))

  const rulesLoaded = !!config.rules
  const rows: TeamRow[] = people.map(person => {
    const profile = profileOf.get(person.user_id)
    const onScheme = person.on_scheme
    let tenureYear: number | null = null
    let monthState: TeamMonth = { kind: 'not_shown' }
    if (onScheme && person.scheme_active) {
      if (!person.joining_date) monthState = { kind: 'cannot', reason: 'no_joining_date' }
      else if (rulesLoaded && facts) {
        const view = buildMonthView({ subjectId: person.user_id, month, config, facts })
        if (view.kind === 'ok') {
          tenureYear = view.person.tenureYear
          monthState = {
            kind: 'worked_out', targetPaise: view.target.amountPaise, targetUsedPaise: view.target.usedPaise, targetMet: view.target.met,
            salesPaise: view.salesPaise, bandId: view.band.id, orders: countOrders(view),
          }
        } else if (view.kind === 'cannot_work_out') {
          monthState = { kind: 'cannot', reason: view.reason === 'no_joining_date' ? 'no_joining_date' : 'engine' }
        } else if (view.kind === 'not_on_scheme') {
          monthState = { kind: 'cannot', reason: 'not_on_scheme' }
        }
      }
    }
    return {
      userId: person.user_id,
      name: person.full_name,
      code: person.employee_code,
      joiningDate: person.joining_date,
      exitDate: person.exit_date,
      employeeActive: person.is_active,
      onScheme,
      role: person.scheme_role,
      schemeActive: person.scheme_active === true,
      structureOverride: profile?.structure_override ?? null,
      tenureYear,
      targets: config.custom_targets
        .filter(t => t.user_id === person.user_id)
        .map(t => ({ id: t.id, amountPaise: cents(t.amount_paise), fromMonth: t.from_month, toMonth: t.to_month })),
      inPod: inPod.has(person.user_id),
      month: monthState,
    }
  })

  return {
    month,
    nextMonth,
    rulesLoaded,
    canSeeSales: facts != null,
    people: rows,
    pods,
    problems: rows
      .filter(r => r.onScheme && r.schemeActive && !r.joiningDate)
      .map(r => ({ userId: r.userId, name: r.name, reason: 'no_joining_date' as const })),
  }
}

/** The months a change may start in: this month and the next eleven (nothing in the past, ever). */
export function startMonths(month: string, shift: (m: string, by: number) => string, count = 12): string[] {
  return Array.from({ length: count }, (_, i) => shift(month, i))
}

/** Whether a new target window starting at `from` and open-ended collides with a window the person already has. */
export function targetCollides(existing: readonly TeamTarget[], from: string): TeamTarget | null {
  return existing.find(t => t.toMonth == null || t.toMonth >= from) ?? null
}

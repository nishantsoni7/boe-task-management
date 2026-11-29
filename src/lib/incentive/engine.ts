/**
 * Sales incentive engine: one employee, one sales month.
 *
 *   calculateMonth({ employee, salesMonth, orders, credits, rules })
 *
 * Pure and exact: integer paise and basis points, BigInt for the products
 * (amount x rate x multiplier passes 2^53 on a ~100-crore order), rounding
 * once, at the end, per order. See ./types.ts for the units.
 *
 * What it does, in the order it does it:
 *   1. structure (joining date, or the admin's override), tenure year, target;
 *   2. keeps the orders (and senior credits) whose first-advance date is in the
 *      sales month, oldest first;
 *   3. band = the band holding the month's total net value of the lines that
 *      count for band; cap = caps[structure][tenure year][band];
 *   4. walks the lines oldest first and lets the target absorb net value; the
 *      rest earns  eligible x client-type %,  capped per order, then the pod
 *      multiplier if the order was assisted.
 *
 * Nothing here knows about dispatch dates, payouts or what has been paid. An
 * order's sales month fixes its band, cap, target and tenure for ever; WHEN it
 * is paid is the payout layer's job.
 */

import type {
  Band,
  EngineCredit,
  EngineEmployee,
  EngineOrder,
  IncentiveRules,
  IncentiveStatus,
  IsoDate,
  LineResult,
  MonthInput,
  MonthResult,
  YearMonth,
} from './types'

/** Thrown for bad input or a rule set that cannot answer. A message the owner can act on, never a silent zero. */
export class IncentiveInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'IncentiveInputError'
  }
}

function fail(message: string): never {
  throw new IncentiveInputError(message)
}

// ── exact arithmetic ────────────────────────────────────────────────────────
// ES2017 target: no `10n` literals, so BigInt() calls.
const BP = BigInt(10000) // basis-point denominator
const BP_SQUARED = BigInt(100000000) // a rate and a multiplier are both in basis points

/** Round-half-up of n/d for n >= 0 (every value reaching here is non-negative). */
function divRound(n: bigint, d: bigint): bigint {
  return (n * BigInt(2) + d) / (d * BigInt(2))
}

function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b
}

function assertPaise(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail(`${what} must be a whole number of paise, 0 or more (got ${value})`)
  }
}

function assertBasisPoints(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail(`${what} must be a whole number of basis points, 0 or more (got ${value})`)
  }
}

// ── dates ───────────────────────────────────────────────────────────────────
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function parseDate(value: IsoDate, what: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) fail(`${what} must be a date like 2026-12-05 (got "${value}")`)
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) fail(`${what} is not a real date (got "${value}")`)
  return { y, m, d }
}

function parseMonth(value: YearMonth, what: string): { y: number; m: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) fail(`${what} must be a month like 2026-12 (got "${value}")`)
  return { y: Number(match[1]), m: Number(match[2]) }
}

/** The sales month of an order: the month of its first advance payment. */
export function salesMonthOf(firstAdvanceDate: IsoDate): YearMonth {
  parseDate(firstAdvanceDate, 'first advance date')
  return firstAdvanceDate.slice(0, 7)
}

/** Whole months of service on `asOf` (a month completes on the joining day-of-month, or on the month's last day if that day does not exist). */
export function completedMonths(joiningDate: IsoDate, asOf: IsoDate): number {
  const j = parseDate(joiningDate, 'joining date')
  const a = parseDate(asOf, 'as-of date')
  let months = (a.y - j.y) * 12 + (a.m - j.m)
  if (a.d < Math.min(j.d, daysInMonth(a.y, a.m))) months -= 1
  return Math.max(0, months)
}

// ── per-employee facts ──────────────────────────────────────────────────────
export function structureFor(employee: EngineEmployee, rules: IncentiveRules): string {
  if (employee.structureOverride) return employee.structureOverride
  parseDate(employee.joiningDate, 'joining date')
  let chosen: { from: string; id: string } | null = null
  for (const entry of rules.structures) {
    const from = entry.joinedOnOrAfter ?? '0000-00-00'
    if (from <= employee.joiningDate && (chosen === null || from >= chosen.from)) chosen = { from, id: entry.structureId }
  }
  if (!chosen) fail(`no structure covers a joining date of ${employee.joiningDate}`)
  return chosen.id
}

export function tenureYearFor(employee: EngineEmployee, salesMonth: YearMonth, rules: IncentiveRules): number {
  const { y, m } = parseMonth(salesMonth, 'sales month')
  const day = rules.tenureAsOf === 'month_end' ? daysInMonth(y, m) : 1
  const asOf = `${salesMonth}-${String(day).padStart(2, '0')}`
  const years = Math.floor(completedMonths(employee.joiningDate, asOf) / 12) + 1
  return Math.min(rules.maxTenureYear, years)
}

/** A custom target replaces the default for the months it covers; if several cover the month, the latest start wins. */
export function targetFor(employee: EngineEmployee, salesMonth: YearMonth, tenureYear: number, rules: IncentiveRules): number {
  let chosen: { fromMonth: string; amountPaise: number } | null = null
  for (const t of employee.customTargets ?? []) {
    parseMonth(t.fromMonth, 'custom target start month')
    if (t.toMonth) parseMonth(t.toMonth, 'custom target end month')
    assertPaise(t.amountPaise, 'custom target')
    const covers = t.fromMonth <= salesMonth && (!t.toMonth || salesMonth <= t.toMonth)
    if (covers && (chosen === null || t.fromMonth >= chosen.fromMonth)) chosen = t
  }
  if (chosen) return chosen.amountPaise
  const target = rules.defaultTargets[tenureYear]
  if (target === undefined) fail(`no default target is set for tenure year ${tenureYear}`)
  assertPaise(target, `default target for year ${tenureYear}`)
  return target
}

export function bandFor(totalNet: number, bands: Band[]): Band {
  for (const band of bands) {
    if (totalNet >= band.minPaise && (band.maxPaise === null || totalNet < band.maxPaise)) return band
  }
  return fail(`no band holds a monthly total of ${totalNet} paise`)
}

// ── order value ─────────────────────────────────────────────────────────────
/** Net = gross minus every deduction, never below 0. */
export function netOrderValue(grossPaise: number, deductionsPaise: number[]): number {
  assertPaise(grossPaise, 'gross order value')
  let total = 0
  for (const d of deductionsPaise) {
    assertPaise(d, 'deduction')
    total += d
  }
  return Math.max(0, grossPaise - total)
}

/** The net value credited to the assisting senior: the configured share of the parent order's net value, half-up to the paisa. */
export function creditNetValue(parentNetValue: number, rules: IncentiveRules): number {
  assertPaise(parentNetValue, 'parent order net value')
  assertBasisPoints(rules.pod.creditShareBp, 'credit share')
  return Number(divRound(BigInt(parentNetValue) * BigInt(rules.pod.creditShareBp), BP))
}

// ── the month ───────────────────────────────────────────────────────────────
interface Candidate {
  id: string
  kind: 'order' | 'credit'
  parentOrderId: string | null
  stage: string
  firstAdvanceDate: IsoDate
  createdMs: number
  netValue: number
  clientTypeId: string
  assisted: boolean
  countsForTarget: boolean
  countsForBand: boolean
  status: IncentiveStatus
}

function createdMs(createdAt: string, what: string): number {
  const ms = Date.parse(createdAt)
  if (Number.isNaN(ms)) fail(`${what} has no valid created-at timestamp (got "${createdAt}")`)
  return ms
}

function stageRule(rules: IncentiveRules, stage: string, what: string) {
  const rule = rules.stages[stage]
  if (!rule) fail(`${what} is in stage "${stage}", which the rules do not define`)
  return rule
}

function fromOrder(order: EngineOrder, rules: IncentiveRules): Candidate {
  assertPaise(order.netValue, `order ${order.id} net value`)
  const rule = stageRule(rules, order.stage, `order ${order.id}`)
  return {
    id: order.id,
    kind: 'order',
    parentOrderId: null,
    stage: order.stage,
    firstAdvanceDate: order.firstAdvanceDate,
    createdMs: createdMs(order.createdAt, `order ${order.id}`),
    netValue: order.netValue,
    clientTypeId: order.clientTypeId,
    assisted: rules.pod.enabled && order.isAssisted === true,
    countsForTarget: rule.countsForTarget,
    countsForBand: rule.countsForBand,
    status: rule.incentive,
  }
}

/** A credit follows its parent's stage: a cancelled parent takes the credit with it. */
function fromCredit(credit: EngineCredit, rules: IncentiveRules): Candidate {
  const rule = stageRule(rules, credit.parentStage, `the parent of credit ${credit.id}`)
  return {
    id: credit.id,
    kind: 'credit',
    parentOrderId: credit.parentOrderId,
    stage: credit.parentStage,
    firstAdvanceDate: credit.firstAdvanceDate,
    createdMs: createdMs(credit.createdAt, `credit ${credit.id}`),
    netValue: creditNetValue(credit.parentNetValue, rules),
    clientTypeId: credit.parentClientTypeId,
    assisted: false,
    countsForTarget: rule.countsForTarget && rules.pod.creditCountsForTarget,
    countsForBand: rule.countsForBand && rules.pod.creditCountsForBand,
    status: rules.pod.seniorEarnsOnCredit ? rule.incentive : 'none',
  }
}

function inMonth<T extends { firstAdvanceDate: IsoDate }>(items: T[], salesMonth: YearMonth): T[] {
  return items.filter(i => salesMonthOf(i.firstAdvanceDate) === salesMonth)
}

function assertUnique(ids: string[], what: string): void {
  if (new Set(ids).size !== ids.length) fail(`${what} contains the same id twice, which would count it twice`)
}

export function calculateMonth(input: MonthInput): MonthResult {
  const { employee, salesMonth, rules } = input
  parseMonth(salesMonth, 'sales month')
  assertPaise(rules.roundToPaise, 'rounding unit')
  if (rules.roundToPaise === 0) fail('the rounding unit must be at least 1 paisa')

  const structureId = structureFor(employee, rules)
  const tenureYear = tenureYearFor(employee, salesMonth, rules)
  const target = targetFor(employee, salesMonth, tenureYear, rules)

  const orders = input.orders
  const credits = input.credits ?? []
  assertUnique(orders.map(o => o.id), 'the orders')
  assertUnique(credits.map(c => c.id), 'the credits')

  const candidates: Candidate[] = [
    ...inMonth(orders, salesMonth).map(o => fromOrder(o, rules)),
    // With the pod scheme off, credits simply do not exist.
    ...(rules.pod.enabled ? inMonth(credits, salesMonth).map(c => fromCredit(c, rules)) : []),
  ]
  // Oldest first; same day = the one created first; then id so the answer never depends on input order.
  candidates.sort(
    (a, b) =>
      (a.firstAdvanceDate < b.firstAdvanceDate ? -1 : a.firstAdvanceDate > b.firstAdvanceDate ? 1 : 0) ||
      a.createdMs - b.createdMs ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )

  let totalNet = 0
  for (const c of candidates) if (c.countsForBand) totalNet += c.netValue
  const band = bandFor(totalNet, rules.bands)
  const cap = rules.caps[structureId]?.[tenureYear]?.[band.id]
  if (cap === undefined) {
    fail(`no cap is set for structure "${structureId}", tenure year ${tenureYear}, band "${band.id}"`)
  }
  assertPaise(cap, 'cap')

  let remainingTarget = target
  let realised = 0
  let unrealised = 0
  const lines: LineResult[] = []

  for (const c of candidates) {
    const included = c.countsForTarget || c.countsForBand || c.status !== 'none'
    const absorbed = included && c.countsForTarget ? Math.min(c.netValue, remainingTarget) : 0
    remainingTarget -= absorbed
    const eligible = included ? c.netValue - absorbed : 0

    const base = {
      id: c.id,
      kind: c.kind,
      parentOrderId: c.parentOrderId,
      stage: c.stage,
      firstAdvanceDate: c.firstAdvanceDate,
      netValue: c.netValue,
      included,
      countsForTarget: c.countsForTarget,
      countsForBand: c.countsForBand,
      absorbed,
      eligible,
      cap,
    }

    if (!included || c.status === 'none') {
      lines.push({ ...base, pctBp: 0, uncapped: 0, capApplied: false, multiplierBp: Number(BP), incentive: 0, status: 'none' })
      continue
    }

    const pctBp = rules.clientTypePctBp[c.clientTypeId]
    if (pctBp === undefined) fail(`${c.kind} ${c.id} has client type "${c.clientTypeId}", which the rules give no percentage`)
    assertBasisPoints(pctBp, `percentage for ${c.clientTypeId}`)
    const multiplierBp = c.assisted ? rules.pod.juniorMultiplierBp : Number(BP)
    assertBasisPoints(multiplierBp, 'junior multiplier')

    // Everything below is paise x 10^4 (after the rate) or x 10^8 (after the multiplier too).
    const uncappedScaled = BigInt(eligible) * BigInt(pctBp)
    const capScaled = BigInt(cap) * BP
    const multiplier = BigInt(multiplierBp)
    let finalScaled: bigint
    let capApplied: boolean
    if (!c.assisted || rules.pod.multiplierAfterCap) {
      finalScaled = minBig(uncappedScaled, capScaled) * multiplier
      capApplied = uncappedScaled > capScaled
    } else {
      finalScaled = minBig(uncappedScaled * multiplier, capScaled * BP)
      capApplied = uncappedScaled * multiplier > capScaled * BP
    }
    // shortcut: rounding is always half-up; upgrade if the owner ever wants down or banker's rounding.
    const unit = BigInt(rules.roundToPaise)
    const incentive = Number(divRound(finalScaled, BP_SQUARED * unit) * unit)

    if (c.status === 'realised') realised += incentive
    else unrealised += incentive

    lines.push({
      ...base,
      pctBp,
      uncapped: Number(divRound(uncappedScaled, BP)),
      capApplied,
      multiplierBp,
      incentive,
      status: c.status,
    })
  }

  const targetAchieved = target - remainingTarget
  return {
    structureId,
    tenureYear,
    target,
    targetAchieved,
    targetShortfall: remainingTarget,
    targetMet: remainingTarget === 0,
    totalNet,
    bandId: band.id,
    cap,
    realised,
    unrealised,
    lines,
  }
}

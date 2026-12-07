// One day seen by both attendance machines, joined into the fullest day.
//
// Owner decision, 2026-12-07: while the old machine (the Excel upload) and the
// new machine (Minop) are both in use, people punch on either or both, so a day
// is the earliest punch-in and the latest punch-out from the two together.
//
// Pure: no clock, no database. Used by the Excel preview and import (an upload
// joins a day the new machine already saved) and by the machine writer (a late
// machine punch joins a day already saved, and never removes a time from it).

import { DOUBLE_TAP_MINUTES } from '../minop/machineDay'
import { parseStoredDirectionSource, resolveDirectionSource, type PunchDirectionSource } from './punchDirection'

export type DayTimes = {
  check_in_at: string | null
  check_out_at: string | null
}

export type JoinedDay = DayTimes & {
  status: 'present' | 'checked_in'
  direction_source: PunchDirectionSource
}

type Punch = { at: number; side: 'in' | 'out'; direction: PunchDirectionSource }

function punchesOf(day: DayTimes, direction: unknown): Punch[] {
  const source = resolveDirectionSource(parseStoredDirectionSource(direction))
  const punches: Punch[] = []
  if (day.check_in_at) punches.push({ at: Date.parse(day.check_in_at), side: 'in', direction: source })
  if (day.check_out_at) punches.push({ at: Date.parse(day.check_out_at), side: 'out', direction: source })
  return punches
}

/**
 * The fullest day from two readings of it. Each reading carries how its own
 * IN/OUT split was established (`'confirmed'`, `'inferred'` or a stored NULL).
 *
 * Punches under DOUBLE_TAP_MINUTES apart are one punch, as on the machine: a tap
 * on both machines at arrival must not read as a one-minute day. That one punch
 * keeps the side and the provenance of the reading it came from.
 */
export function joinDay(
  a: DayTimes & { direction_source: unknown },
  b: DayTimes & { direction_source: unknown },
): JoinedDay {
  const punches = [...punchesOf(a, a.direction_source), ...punchesOf(b, b.direction_source)]
    .filter(p => Number.isFinite(p.at))
    .sort((x, y) => x.at - y.at)

  if (punches.length === 0) {
    return { check_in_at: null, check_out_at: null, status: 'checked_in', direction_source: 'inferred' }
  }

  const first = punches[0]
  const last = punches[punches.length - 1]
  // One spelling for every time, so the same day never differs by its text.
  const iso = (p: Punch) => new Date(p.at).toISOString()

  if (last.at - first.at >= DOUBLE_TAP_MINUTES * 60_000) {
    return { check_in_at: iso(first), check_out_at: iso(last), status: 'present', direction_source: 'confirmed' }
  }

  return {
    check_in_at: first.side === 'in' ? iso(first) : null,
    check_out_at: first.side === 'in' ? null : iso(last),
    status: 'checked_in',
    direction_source: first.direction,
  }
}

/**
 * An uploaded day against the day already stored: joined when the new machine
 * saved that day, otherwise null and the upload replaces the stored day as it
 * always has. The Excel preview and import both call this, so the day an admin
 * checks is the day that is saved.
 *
 * shortcut: a joined day stays marked as the machine's, so a second upload joins
 * it again and cannot shorten it; fix such a day with a correction, and keep each
 * upload's punches in their own table if shortening is ever needed.
 */
export function joinUploadWithMachineDay(
  uploaded: DayTimes & { direction_source: unknown },
  stored: (DayTimes & { punch_direction_source?: string | null; source?: string | null }) | undefined,
): JoinedDay | null {
  if (stored?.source !== 'minop') return null
  return joinDay(uploaded, { ...stored, direction_source: stored.punch_direction_source })
}

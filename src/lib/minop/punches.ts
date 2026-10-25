// Turning a stored Minop delivery into de-duplicated punches (shadow mode).
//
// Reads ONLY the real device shape, `{"trans":[{txnId, dvcId, dvcIP, punchId,
// txnDateTime, mode}]}`. It never decides anything about employees, attendance
// or payroll: the result is written to public.minop_punches, which no payroll
// code reads. Minop stays collection-only (collectionMode.ts).

/**
 * The device's wall clock is assumed to be IST (+05:30). Unconfirmed until a
 * test punch is compared with a real clock, so it lives in this one constant.
 */
export const MINOP_DEVICE_UTC_OFFSET_MINUTES = 330

export type MinopPunchRow = {
  dvc_id: string
  txn_id: string
  minop_user_id: string
  /** `YYYY-MM-DD HH:mm:ss`, exactly as the device sent it. */
  punch_local: string
  /** UTC instant, ISO-8601, derived from punch_local and the offset above. */
  punch_at: string
  mode: string | null
}

const DEVICE_TIME = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** The device sends numbers and strings interchangeably (punchId is a number). */
function idString(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && value.trim() !== '') return value.trim()
  return null
}

/** `YYYY-MM-DD HH:mm:ss` device time -> UTC ISO string, or null if not a real date. */
export function deviceTimeToUtcIso(local: string, offsetMinutes = MINOP_DEVICE_UTC_OFFSET_MINUTES): string | null {
  const m = DEVICE_TIME.exec(local)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number)
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s)
  const check = new Date(asUtc)
  // Date.UTC rolls 31 Feb over to March; a real timestamp must round-trip.
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  if (h > 23 || mi > 59 || s > 59) return null
  return new Date(asUtc - offsetMinutes * 60_000).toISOString()
}

/**
 * Every readable punch in a delivery payload. Unreadable entries are skipped,
 * never guessed; the raw delivery still holds them. A missing txnId falls back
 * to `punchId|txnDateTime` so a replay still lands on the same key.
 */
export function extractMinopPunches(payload: unknown): MinopPunchRow[] {
  const root = record(payload)
  const trans = root && Array.isArray(root.trans) ? root.trans : []
  const rows: MinopPunchRow[] = []

  for (const entry of trans) {
    const punch = record(entry)
    if (!punch) continue
    const minopUserId = idString(punch.punchId)
    const local = typeof punch.txnDateTime === 'string' ? punch.txnDateTime.trim() : ''
    const punchAt = deviceTimeToUtcIso(local)
    if (!minopUserId || !punchAt) continue

    const dvcId = idString(punch.dvcId) ?? 'unknown'
    rows.push({
      dvc_id: dvcId,
      txn_id: idString(punch.txnId) ?? `${minopUserId}|${local}`,
      minop_user_id: minopUserId,
      punch_local: local.replace('T', ' '),
      punch_at: punchAt,
      mode: idString(punch.mode),
    })
  }
  return rows
}

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>
}

/**
 * Best-effort: records the punches of an already-stored delivery. It must never
 * throw, because the raw delivery is safe and Minop's acknowledgement must not
 * depend on this derived table.
 */
export async function recordMinopPunches(
  svc: RpcClient,
  deliveryId: string,
  payload: unknown,
): Promise<void> {
  try {
    const punches = extractMinopPunches(payload)
    if (punches.length === 0) return
    const { error } = await svc.rpc('minop_record_punches', { p_delivery_id: deliveryId, p_punches: punches })
    if (error) console.error('[minop/punches] record failed:', error.message)
  } catch (error) {
    console.error('[minop/punches] record failed:', error instanceof Error ? error.message : 'unknown error')
  }
}

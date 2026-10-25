// One-off, idempotent backfill of public.minop_punches from the stored
// deliveries. Read-mostly: it only calls minop_record_punches(), which writes
// minop_punches and minop_punch_sightings and nothing else. Safe to re-run.
//
//   node scripts/minop-backfill-punches.mjs            # dry run: counts only
//   node scripts/minop-backfill-punches.mjs --apply    # writes
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the
// environment or .env.local. Values are never printed.

import fs from 'node:fs'

const OFFSET_MINUTES = 330 // keep in step with src/lib/minop/punches.ts
const apply = process.argv.includes('--apply')

function loadEnv() {
  const env = { ...process.env }
  if (fs.existsSync('.env.local')) {
    for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z_]+)=(.*)$/.exec(line)
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
  return env
}

const env = loadEnv()
const base = env.NEXT_PUBLIC_SUPABASE_URL
const key = env.SUPABASE_SERVICE_ROLE_KEY
if (!base || !key) { console.error('Supabase URL / service key not configured'); process.exit(1) }
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

function toUtcIso(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(local)
  if (!m) return null
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number)
  const t = Date.UTC(y, mo - 1, d, h, mi, s)
  const c = new Date(t)
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) return null
  return new Date(t - OFFSET_MINUTES * 60_000).toISOString()
}

const id = v => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' && v.trim() ? v.trim() : null)

function extract(payload) {
  const rows = []
  for (const p of Array.isArray(payload?.trans) ? payload.trans : []) {
    const uid = id(p?.punchId)
    const local = typeof p?.txnDateTime === 'string' ? p.txnDateTime.trim() : ''
    const at = toUtcIso(local)
    if (!uid || !at) continue
    rows.push({
      dvc_id: id(p.dvcId) ?? 'unknown',
      txn_id: id(p.txnId) ?? `${uid}|${local}`,
      minop_user_id: uid,
      punch_local: local.replace('T', ' '),
      punch_at: at,
      mode: id(p.mode),
    })
  }
  return rows
}

let deliveries = 0, withPunches = 0, punches = 0, newPunches = 0
for (let from = 0; ; from += 500) {
  const res = await fetch(`${base}/rest/v1/minop_webhook_deliveries?select=id,payload&processing_status=eq.received&order=received_at.asc&limit=500&offset=${from}`, { headers })
  if (!res.ok) { console.error('read failed', res.status); process.exit(1) }
  const batch = await res.json()
  for (const d of batch) {
    deliveries++
    const rows = extract(d.payload)
    if (!rows.length) continue
    withPunches++; punches += rows.length
    if (!apply) continue
    const r = await fetch(`${base}/rest/v1/rpc/minop_record_punches`, {
      method: 'POST', headers, body: JSON.stringify({ p_delivery_id: d.id, p_punches: rows }),
    })
    if (!r.ok) { console.error('record failed', r.status, (await r.text()).slice(0, 200)); process.exit(1) }
    newPunches += Number(await r.json())
  }
  if (batch.length < 500) break
}
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', deliveries, deliveriesWithPunches: withPunches, punchRecords: punches, newDistinctPunches: apply ? newPunches : undefined }))

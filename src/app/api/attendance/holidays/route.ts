import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { parseHoliday } from '@/lib/payroll/holidayInput'

const COLUMNS = 'id, holiday_date, holiday_name:description, holiday_type, half_session, created_at'

function svc() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

async function requireAdmin(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!token) return null

  const db = svc()
  const { data: { user }, error } = await db.auth.getUser(token)
  if (error || !user) return null

  const { data: profile } = await db.from('users').select('role').eq('id', user.id).single()
  if (!profile || profile.role !== 'admin') return null

  return { db, user }
}

export async function GET(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  if (!token) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const db = svc()
  const { data: { user }, error: authErr } = await db.auth.getUser(token)
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await db.from('users').select('role').eq('id', user.id).single()
  if (!profile || profile.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { data, error } = await db
    .from('payroll_holidays')
    .select(COLUMNS)
    .order('holiday_date', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ holidays: data })
}

// payroll_holidays.holiday_date is UNIQUE: say so in plain words.
function writeError(error: { code?: string; message: string }) {
  return error.code === '23505'
    ? NextResponse.json({ error: 'Another holiday is already saved on this date.' }, { status: 409 })
    : NextResponse.json({ error: error.message }, { status: 500 })
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = parseHoliday(await req.json().catch(() => null))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await auth.db
    .from('payroll_holidays')
    .insert(parsed.row)
    .select(COLUMNS)
    .single()

  if (error) return writeError(error)
  return NextResponse.json({ holiday: data }, { status: 201 })
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json().catch(() => null)
  const id = body?.id
  if (typeof id !== 'string' || !id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  const parsed = parseHoliday(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await auth.db
    .from('payroll_holidays')
    .update(parsed.row)
    .eq('id', id)
    .select(COLUMNS)
    .maybeSingle()

  if (error) return writeError(error)
  if (!data) return NextResponse.json({ error: 'This holiday no longer exists. Reload the page.' }, { status: 404 })
  return NextResponse.json({ holiday: data })
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin(req)
  if (!auth) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(req.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 })

  const { error } = await auth.db.from('payroll_holidays').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

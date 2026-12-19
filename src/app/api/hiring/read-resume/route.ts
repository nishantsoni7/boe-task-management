import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { answerJson, jsonFormat } from '@/lib/ai/structuredOutput'
import { photoRateLimiter } from '@/lib/pricing/photoRun'
import { HIRING_FILES_BUCKET } from '@/lib/hiring/files'
import {
  MAX_IMAGE_BYTES, RESUME_SYSTEM_PROMPT, cleanReading, docxText, pickResume, resumeInstruction, resumeSchema,
  type ReadResumeReply, type ReaderOpening, type ReaderRole,
} from '@/lib/hiring/resumeReader'

// POST /api/hiring/read-resume { candidateId }  (Hiring piece 5, owner 19 Dec 2026)
// Reads the candidate's newest resume with Claude, fills the boxes still empty, adds a role if there is none, and marks
// which must-haves of each opening the person is on the resume does not show (save_hiring_ai_reading). Only someone who
// may edit candidates can call it. Every read is made as the caller, so the table and file policies decide what is seen.
// The file goes to the AI service once and is not stored or logged here.
// THE RESUME IS DATA: the model fills a fixed schema, and cleanReading keeps only values inside the table's limits.

export const runtime = 'nodejs'
export const maxDuration = 60

// Owner's choice (19 Dec 2026): the cheapest model. HIRING_RESUME_MODEL switches it without a release.
const MODEL = process.env.HIRING_RESUME_MODEL || 'claude-haiku-5-5'
// shortcut: per-instance memory (as the photo readers); 60 a minute covers a bulk upload read one by one.
const rateLimited = photoRateLimiter(60)

const reply = (body: ReadResumeReply, status = 200) => NextResponse.json(body, { status })

type FileRow = { path: string; file_name: string; mime_type: string; size_bytes: number; kind: string; created_at: string }
type RoleRow = { id: string; name: string; hiring_departments: { name: string; is_active: boolean } | null }
type LinkRow = { opening_id: string; hiring_openings: { title: string | null; must_haves: string[]; status: string; hiring_roles: { name: string } | null } | null }

export async function POST(req: NextRequest) {
  const token = (req.headers.get('authorization') ?? '').replace('Bearer ', '').trim()
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!token || !url || !anon) return reply({ ok: false, code: 'auth', error: 'Sign in again.' }, 401)
  const db = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } })
  const { data: who, error: whoErr } = await db.auth.getUser(token)
  if (whoErr || !who.user) return reply({ ok: false, code: 'auth', error: 'Sign in again.' }, 401)
  const { data: access } = await db.rpc('hiring_my_access')
  if ((access as { can_edit?: boolean } | null)?.can_edit !== true) {
    return reply({ ok: false, code: 'auth', error: 'Your access level cannot edit candidates, so it cannot read resumes.' }, 403)
  }

  const body = await req.json().catch(() => null) as { candidateId?: unknown } | null
  const candidateId = typeof body?.candidateId === 'string' && /^[0-9a-f-]{36}$/i.test(body.candidateId) ? body.candidateId : null
  if (!candidateId) return reply({ ok: false, code: 'failed', error: 'Which candidate?' }, 400)

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return reply({ ok: false, code: 'not_configured', error: 'Resume reading is not set up yet.' }, 503)
  if (rateLimited(who.user.id, 1)) return reply({ ok: false, code: 'busy', error: 'Too many resumes in a minute. Wait a little and press Read with AI.' }, 429)

  const [files, roleRows, links] = await Promise.all([
    db.from('hiring_candidate_files').select('path, file_name, mime_type, size_bytes, kind, created_at').eq('candidate_id', candidateId),
    db.from('hiring_roles').select('id, name, hiring_departments(name, is_active)').eq('is_active', true).order('sort_order'),
    db.from('hiring_candidate_openings').select('opening_id, hiring_openings(title, must_haves, status, hiring_roles(name))').eq('candidate_id', candidateId),
  ])
  if (files.error || roleRows.error || links.error) return reply({ ok: false, code: 'failed', error: 'Could not open this candidate. Try again.' }, 502)
  const file = pickResume((files.data ?? []) as FileRow[])
  if (!file) return reply({ ok: false, code: 'no_file', error: 'There is no resume to read. Add the resume first.' })

  const roles: ReaderRole[] = ((roleRows.data ?? []) as unknown as RoleRow[])
    .filter(r => r.hiring_departments?.is_active)
    .map(r => ({ id: r.id, label: `${r.hiring_departments!.name}: ${r.name}` }))
  const openings: ReaderOpening[] = ((links.data ?? []) as unknown as LinkRow[])
    .filter(l => l.hiring_openings && l.hiring_openings.status !== 'closed' && l.hiring_openings.must_haves.length > 0)
    .map(l => ({ opening_id: l.opening_id, name: l.hiring_openings!.title || l.hiring_openings!.hiring_roles?.name || 'Opening', must_haves: l.hiring_openings!.must_haves }))

  const { data: blob, error: dlErr } = await db.storage.from(HIRING_FILES_BUCKET).download(file.path)
  if (dlErr || !blob) return reply({ ok: false, code: 'failed', error: 'Could not open the resume file. Try again.' }, 502)
  const bytes = new Uint8Array(await blob.arrayBuffer())

  let resume: object
  const m = file.mime_type
  if (m === 'application/pdf') {
    resume = { type: 'document', source: { type: 'base64', media_type: m, data: Buffer.from(bytes).toString('base64') } }
  } else if (m === 'image/jpeg' || m === 'image/png' || m === 'image/webp') {
    if (bytes.length > MAX_IMAGE_BYTES) return reply({ ok: false, code: 'unreadable', error: `${file.file_name} is a photo over 5 MB, which the AI cannot take. Type the details.` })
    resume = { type: 'image', source: { type: 'base64', media_type: m, data: Buffer.from(bytes).toString('base64') } }
  } else {
    const text = m.includes('openxmlformats') ? docxText(bytes) : null
    if (!text) return reply({ ok: false, code: 'unreadable', error: `The AI cannot read ${file.file_name} (an old Word .doc or an iPhone HEIC photo). Type the details.` })
    resume = { type: 'text', text: `Resume (${file.file_name}):\n\n${text}` }
  }

  let res: Response
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(55_000),
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODEL, max_tokens: 4000,
        system: RESUME_SYSTEM_PROMPT,
        output_config: { effort: 'low', format: jsonFormat(resumeSchema(roles)) },
        messages: [{ role: 'user', content: [resume, { type: 'text', text: resumeInstruction(roles, openings) }] }],
      }),
    })
  } catch { return reply({ ok: false, code: 'failed', error: 'Reading the resume took too long. Press Read with AI to try again.' }, 504) }
  if (!res.ok) {
    const detail = await res.json().catch(() => null) as { error?: { type?: string; message?: string } } | null
    const said = String(detail?.error?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    console.error('hiring read-resume: provider refused', { model: MODEL, status: res.status, type: detail?.error?.type, message: said })
    if (res.status === 429 || res.status === 529) return reply({ ok: false, code: 'busy', error: 'The reading service is busy. Try again in a minute.' }, 503)
    return reply({ ok: false, code: 'failed', error: `The reading service answered ${res.status}${said ? `: ${said}` : ''}` }, 502)
  }
  const raw = answerJson(await res.json().catch(() => null) as Parameters<typeof answerJson>[0])
  if (raw === undefined) return reply({ ok: false, code: 'failed', error: 'The resume could not be read. Type the details.' }, 502)

  const { data: saved, error: saveErr } = await db.rpc('save_hiring_ai_reading', { p_candidate_id: candidateId, p: cleanReading(raw, roles, openings) })
  if (saveErr) {
    console.error('hiring read-resume: save refused', { message: saveErr.message })
    return reply({ ok: false, code: 'failed', error: saveErr.message.replace(/^HIRING_[A-Z_]+:\s*/, '') || 'Could not save what was read.' }, 502)
  }
  const s = saved as { filled: string[]; phone_taken_by: number | null; fits: number }
  return reply({ ok: true, filled: s.filled ?? [], phone_taken_by: s.phone_taken_by ?? null, fits: s.fits ?? 0 })
}

/**
 * Sales, Add lead: the enquiry's photos and files (owner, 2026-12-07; migration 20270923000000).
 *
 * Run:
 *   npm run test:file -- src/components/salesLeads/addLeadFiles.test.tsx
 *
 * The database half was rehearsed against the live database in a rolled-back transaction (13 checks: the creator may
 * upload, the refusals, one entry with two files, the lead itself unchanged, the eleventh file refused). These tests pin
 * the migration's shape and what the screen draws and calls.
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import '@/lib/testing/cssModuleStub'
import { EnquiryFilesField, type EnquiryFile, type useEnquiryFiles } from './AddLeadFiles'
import { LEAD_FILES_MAX } from '@/lib/salesLeads/files'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r/g, '')
const sql = read('supabase/migrations/20270923000000_sales_add_lead_files.sql')
const code = sql.split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n')

describe('the migration', () => {
  test('it changes no table, column, policy or row', () => {
    assert.ok(!/\balter table\b|\bdrop table\b|\bcreate table\b|\bcreate policy\b|\bdrop policy\b|\bupdate public\.|\bdelete from\b/i.test(code))
    assert.ok(!/insert into public\.sales_leads\b/.test(code))
  })

  test('the upload rule keeps everything it allowed and adds only the person who added the lead, for 30 minutes', () => {
    const fn = /create or replace function public\.sales_lead_files_can_write[\s\S]*?\$\$;/.exec(code)?.[0] ?? ''
    for (const kept of ["l.assigned_to is not null", "l.stage not in ('converted', 'dead')", 'l.assigned_to = auth.uid()', "resolve_permission(auth.uid(), 'sales', 'assign')", "module_entry_open('sales')"]) {
      assert.ok(fn.includes(kept), kept)
    }
    assert.ok(fn.includes("or (l.created_by = auth.uid() and l.created_at > now() - interval '30 minutes')"))
  })

  test('the files go on one entry of the activity, and the lead is not touched', () => {
    const fn = /create function public\.add_sales_lead_enquiry_files[\s\S]*?\$\$;/.exec(code)?.[0] ?? ''
    assert.ok(fn.includes("public.sales_leads_require('create')"))
    assert.ok(fn.includes('v_row.created_by is distinct from v_uid'), 'only the person who added it')
    assert.ok(fn.includes("insert into public.sales_lead_activities (lead_id, kind, outcome, note"))
    assert.ok(fn.includes("values (p_id, 'note', 'note', 'Photos and files from the enquiry.'"))
    assert.ok(!fn.includes('sales_lead_record('), 'sales_lead_record would move the stage and the follow-up')
    assert.ok(fn.includes("o.owner_id = auth.uid()::text"), 'only objects the caller uploaded')
    assert.ok(fn.includes(`> ${LEAD_FILES_MAX} then raise exception 'SALES_INVALID: Attach up to ${LEAD_FILES_MAX} files to a new lead.'`))
    assert.ok(code.includes('revoke all on function public.add_sales_lead_enquiry_files(uuid, jsonb) from public, anon;'))
    assert.ok(code.includes('grant execute on function public.add_sales_lead_enquiry_files(uuid, jsonb) to authenticated;'))
  })

  test('Day Close counts calls and WhatsApp only, so the entry is never counted as work', () => {
    assert.ok(read('src/lib/dayClose/server.ts').includes(".in('kind', ['call', 'whatsapp'])"))
  })
})

describe('the repeat enquiry migration', () => {
  const rsql = read('supabase/migrations/20270924000000_sales_repeat_enquiry_files.sql')
  const rcode = rsql.split('\n').filter(l => !l.trimStart().startsWith('--')).join('\n')

  test('it changes no table, column, policy or row', () => {
    assert.ok(!/\balter table\b|\bdrop table\b|\bcreate table\b|\bcreate policy\b|\bdrop policy\b|\bupdate public\.|\bdelete from\b|\binsert into public\.sales_leads\b/i.test(rcode))
  })

  test('the upload rule keeps both earlier ways in and adds whoever recorded a repeat enquiry, for 30 minutes', () => {
    const fn = /create or replace function public\.sales_lead_files_can_write[\s\S]*?\$\$;/.exec(rcode)?.[0] ?? ''
    for (const kept of ['l.assigned_to = auth.uid()', "resolve_permission(auth.uid(), 'sales', 'assign')", "or (l.created_by = auth.uid() and l.created_at > now() - interval '30 minutes')"]) {
      assert.ok(fn.includes(kept), kept)
    }
    assert.ok(fn.includes("e.kind = 'enquired_again' and e.actor = auth.uid() and e.at > now() - interval '30 minutes'"))
  })

  test('the files go on one entry that names the repeat enquiry, and the lead is not touched', () => {
    const fn = /create or replace function public\.add_sales_lead_enquiry_files[\s\S]*?\$\$;/.exec(rcode)?.[0] ?? ''
    assert.ok(fn.includes("public.sales_leads_require('create')"))
    assert.ok(fn.includes("e.kind = 'enquired_again' and e.actor = v_uid"))
    assert.ok(fn.includes("else 'Photos and files from the repeat enquiry.' end"))
    assert.ok(!fn.includes('sales_lead_record('))
    assert.ok(fn.includes("o.owner_id = auth.uid()::text"))
    assert.ok(fn.includes(`) > ${LEAD_FILES_MAX} then raise exception 'SALES_INVALID: Attach up to ${LEAD_FILES_MAX} files to an enquiry.'`))
  })
})

describe('the Lead Master drawer', () => {
  const drawer = read('src/components/salesLeads/LeadPanel.tsx')

  test('it lists the photos and files of every update that brought some, newest first, as the Lead Board draws them', () => {
    assert.ok(drawer.includes("import { FileList, useFileLinks } from './LeadFileList'"), 'the same list and links as the Lead Board')
    assert.ok(drawer.includes('.filter(a => (a.files ?? []).length > 0).sort((a, b) => b.at.localeCompare(a.at))'))
    assert.ok(drawer.includes('{filed.length > 0 && ('), 'no section for a lead without files')
    assert.ok(drawer.includes('Photos and files ({paths.length})') && drawer.includes('<FileList files={a.files ?? []} links={links} />'))
    assert.ok(drawer.indexOf('Photos and files (') < drawer.indexOf('>History</h3>'), 'between Details and History')
    assert.ok(read('src/lib/salesLeads/api.ts').includes('activities?: Activity[] }'), 'the drawer reads the updates get_sales_lead already returns')
  })

  test('the drawer does not load the Lead Board popup to draw them', () => {
    assert.ok(!drawer.includes("from './WorkPanel'"))
    assert.ok(!read('src/components/salesLeads/LeadFileList.tsx').includes("from './WorkPanel'"))
  })
})

describe('the screen', () => {
  const add = read('src/components/salesLeads/AddLeadScreen.tsx')
  const files = read('src/components/salesLeads/AddLeadFiles.tsx')

  test('nothing uploads before the lead is saved, and the files go on it in one call', () => {
    const save = add.indexOf('const result = await createLead(')
    const send = add.indexOf('await sendFiles(result.lead, andAnother)')
    assert.ok(save > 0 && send > save)
    assert.ok(files.includes('await addEnquiryFiles(supabase, leadId, ready)'))
    assert.ok(read('src/lib/salesLeads/api.ts').includes("s.rpc('add_sales_lead_enquiry_files', { p_id: id, p_files: files })"))
  })

  test('a file that did not upload keeps the person here, with the saved lead locked', () => {
    assert.ok(add.includes("if (!allUp) { setAfter({ lead, andAnother }); return }"))
    assert.ok(add.includes('disabled={after !== null}'), 'the form cannot be saved twice')
    assert.ok(add.includes("'Try the files again'") && add.includes('Go on without them'))
  })

  test('files can be picked, dropped anywhere on the page, or pasted', () => {
    assert.ok(files.includes("window.addEventListener('drop', drop)"))
    assert.ok(files.includes("document.addEventListener('paste', paste)"))
    assert.ok(files.includes("(data?.types ?? []).includes('text/plain')) return"), 'text pasted into a box stays text')
    assert.ok(files.includes('type="file" multiple hidden accept={LEAD_FILE_ACCEPT}'))
    assert.ok(add.includes('usePageFiles(files.add, ready && canCreate && !after && !saving && !repeating)'))
  })

  test('a repeat enquiry takes the queued files to the lead it is recorded on, and a retry does not record it twice', () => {
    const fn = add.slice(add.indexOf('async function repeatEnquiry('), add.indexOf('const missing: string[]'))
    assert.ok(fn.includes('if (!repeated.current.has(lead.id))') && fn.includes('repeated.current.add(lead.id)'))
    assert.ok(fn.indexOf('await recordEnquiry(') < fn.indexOf('await files.upload(lead.id)'))
    assert.ok(fn.indexOf('await files.upload(lead.id)') < fn.indexOf('await files.attach(lead.id)'))
    assert.ok(add.includes('locked={saving || after !== null || repeating}'))
  })

  test('two columns on a laptop, one below 900 px', () => {
    const css = read('src/components/salesLeads/salesLeads.module.css')
    assert.ok(/\.addBody \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/.test(css))
    assert.ok(/@media \(max-width: 900px\) \{\s*\.addBody \{ grid-template-columns: 1fr; \}/.test(css))
  })
})

describe('the field', () => {
  const file = (over: Partial<EnquiryFile>): EnquiryFile => ({
    id: over.name ?? 'f', name: 'f', size: 2048, type: 'image/jpeg', status: 'waiting', path: null, error: null, preview: null,
    source: {} as File, ...over,
  })
  const field = (items: EnquiryFile[], locked = false, refusal = '') => renderToStaticMarkup(
    <EnquiryFilesField locked={locked} files={{ items, refusal, add: () => {}, remove: () => {}, dismissRefusal: () => {} } as unknown as ReturnType<typeof useEnquiryFiles>} />,
  )

  test('empty: the drop zone, its button, and the rules in words', () => {
    const html = field([])
    assert.ok(html.includes('Drop photos or files anywhere on this page'))
    assert.ok(html.includes('Choose files'))
    assert.ok(html.includes(`Up to ${LEAD_FILES_MAX} files, 10 MB each`))
    assert.ok(!html.includes('of 10'), 'no count until a file is there')
  })

  test('a picture shows as itself, a document by its kind, a failure by its reason', () => {
    const html = field([
      file({ name: 'chair.jpg', preview: 'blob:x' }),
      file({ name: 'BOQ rev 2.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 48 * 1024 }),
      file({ name: 'layout.pdf', type: 'application/pdf', status: 'failed', error: 'The upload did not finish. Retry.' }),
    ])
    assert.ok(html.includes('3 of 10'))
    assert.ok(html.includes('src="blob:x"'))
    assert.ok(html.includes('>XLSX<') && html.includes('48 KB'))
    assert.ok(html.includes('The upload did not finish. Retry.'))
    assert.equal((html.match(/aria-label="Remove /g) ?? []).length, 3)
  })

  test('locked while saving: nothing can be added or removed', () => {
    const html = field([file({ name: 'a.jpg' })], true)
    assert.ok(/<button type="button" class="[^"]*" disabled=""[^>]*aria-describedby="sales-add-files-hint"/.test(html))
    assert.ok(/aria-label="Remove a.jpg"/.test(html) && /disabled=""[^>]*aria-label="Remove a.jpg"/.test(html))
  })

  test('a refused file says why', () => {
    assert.ok(field([], false, 'Not added: notes.zip is not a kind we keep.').includes('role="alert"'))
  })
})

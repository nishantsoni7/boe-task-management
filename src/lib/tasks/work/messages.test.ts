// Run: npm run test:file -- src/lib/tasks/work/messages.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterFirstPart, blankMessage, byDay, pairOf, partsOf, previewOf, sendMessage, taskFromText, withText, type DirectMessage } from './messages'

const file = (name: string) => new File(['x'], name, { type: 'application/pdf' })
const client = (insert: object | null, upload: object | null = null) => {
  const rows: Record<string, unknown>[] = [], paths: string[] = []
  return {
    rows, paths,
    supabase: {
      from: () => ({ insert: async (row: Record<string, unknown>) => { rows.push(row); return { error: insert } } }),
      storage: { from: () => ({ upload: async (path: string) => { paths.push(path); return { error: upload } } }) },
    } as unknown as SupabaseClient,
  }
}

test('a chat is the same two people from either side', () => {
  assert.equal(pairOf('b', 'a'), 'a:b')
  assert.equal(pairOf('a', 'b'), 'a:b')
})

test('each file is its own message, the words go with the first, and what is left never repeats them', () => {
  const draft = { ...blankMessage('2027-01-02'), text: ' Two photos ', files: [{ id: 'f1', file: file('a.pdf') }, { id: 'f2', file: file('b.pdf') }] }
  assert.deepEqual(partsOf(draft).map(p => [p.id, p.body, p.file?.name]), [['f1', 'Two photos', 'a.pdf'], ['f2', '', 'b.pdf']])
  assert.deepEqual(partsOf(afterFirstPart(draft)).map(p => [p.id, p.body]), [['f2', '']])
})

test('sending again keeps the id; changing the words makes a new message', () => {
  const draft = { ...blankMessage('2027-01-02'), text: 'ok' }
  assert.equal(partsOf(draft)[0].id, partsOf(draft)[0].id)
  assert.notEqual(partsOf(withText(draft, 'ok then'))[0].id, draft.id)
})

test('a repeat of a message that did arrive counts as sent, with its file', async () => {
  const c = client({ code: '23505', message: 'duplicate key' }, { statusCode: '409', message: 'The resource already exists' })
  assert.equal(await sendMessage(c.supabase, 'me', 'you', { id: 'm1', body: '', file: file('a.pdf') }), null)
  assert.deepEqual(c.paths, ['me/m1.pdf'])
  assert.deepEqual(c.rows, [{ id: 'm1', recipient_id: 'you', body: '', task_id: null, file_path: 'me/m1.pdf', file_name: 'a.pdf' }])
})

test('a refused or failed message says so, and a file that did not go is never announced', async () => {
  assert.match(await sendMessage(client({ code: '42501', message: 'row-level security' }).supabase, 'me', 'you', { id: 'm1', body: 'hi' }) ?? '', /cannot get messages/)
  assert.match(await sendMessage(client({ code: '', message: 'Failed to fetch' }).supabase, 'me', 'you', { id: 'm1', body: 'hi' }) ?? '', /not sent/)
  const c = client(null, { statusCode: '500', message: 'broken' })
  assert.match(await sendMessage(c.supabase, 'me', 'you', { id: 'm1', body: '', file: file('a.pdf') }) ?? '', /a\.pdf was not sent/)
  assert.deepEqual(c.rows, [])
})

test('a task from a message: the first line is the task, the rest stays as details', () => {
  assert.deepEqual(taskFromText(' Send the photo '), { title: 'Send the photo', note: '' })
  assert.deepEqual(taskFromText('Send the photo\nFront and side'), { title: 'Send the photo', note: 'Send the photo\nFront and side' })
  assert.equal(taskFromText('x'.repeat(500)).title.length, 300)
  assert.equal(taskFromText('x'.repeat(500)).note.length, 500)
})

test('days are India\'s days, and the list shows one line', () => {
  const at = (created_at: string) => ({ created_at }) as DirectMessage
  // 18:29 UTC is 11:59 PM in India; a minute later is the next day.
  assert.deepEqual(byDay([at('2027-01-01T18:29:00Z'), at('2027-01-01T18:30:00Z')]).map(d => d.day), ['2027-01-01', '2027-01-02'])
  assert.equal(previewOf({ sender_id: 'me', body: 'one\n two', file_name: null }, 'me'), 'You: one two')
  assert.equal(previewOf({ sender_id: 'you', body: ' ', file_name: 'chair.jpg' }, 'me'), 'chair.jpg')
})

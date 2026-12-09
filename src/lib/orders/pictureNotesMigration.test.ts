/**
 * THE PICTURE-NOTES MIGRATION (20271005000000): additive, and the one function it
 * restates is the 20270122000000 text with exactly the note lines added.
 *
 * Run:
 *   npx tsx --test src/lib/orders/pictureNotesMigration.test.ts
 */

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')
const NEW = read('supabase/migrations/20271005000000_order_submission_picture_notes.sql')
const OLD = read('supabase/migrations/20270122000000_order_submission_internal_details.sql')

const fnOf = (sql: string) => {
  const from = sql.indexOf('create or replace function public.replace_order_submission_parse(')
  const to = sql.indexOf('\n$$;', from)
  assert.ok(from >= 0 && to > from, 'the function is in the file')
  return sql.slice(from, to + 4)
}

describe('picture notes migration', () => {
  test('the restated function differs from the 20270122000000 one by the two note lines only', () => {
    const before = fnOf(OLD).split('\n')
    const after = fnOf(NEW).split('\n')
    const removed = before.filter(l => !after.includes(l))
    const added = after.filter(l => !before.includes(l))
    assert.deepEqual(removed, [
      '    storage_path, mime_type, sha256, source_media_path, anchor_row',
      "    (img ->> 'anchor_row')::integer",
    ])
    assert.deepEqual(added, [
      '    storage_path, mime_type, sha256, source_media_path, anchor_row, note',
      "    (img ->> 'anchor_row')::integer,",
      "    nullif(btrim(coalesce(img ->> 'note', '')), '')",
    ])
    assert.equal(after.length, before.length + 1)
  })

  test('additive: a nullable column, no default, nothing dropped or rewritten', () => {
    assert.match(NEW, /add column if not exists note text;/)
    assert.doesNotMatch(NEW, /note text (not null|default)/)
    // Outside the restated function, whose own text is held by the test above.
    const around = NEW.replace(fnOf(NEW), '')
    assert.doesNotMatch(around, /drop (table|column|function|policy|trigger)/i)
    assert.doesNotMatch(around, /^\s*(update|delete from) public\./im)
    assert.match(NEW, /char_length\(note\) between 1 and 200 and note = btrim\(note\)/)
  })

  test('still service role only, and the self-checks are executed', () => {
    assert.match(NEW, /revoke execute on function public\.replace_order_submission_parse\(uuid, uuid, jsonb\)\s+from public, anon, authenticated;/)
    assert.match(NEW, /grant\s+execute on function public\.replace_order_submission_parse\(uuid, uuid, jsonb\)\s+to service_role;/)
    assert.match(NEW, /SELF-CHECK FAILED: the restated function does not write note/)
  })
})

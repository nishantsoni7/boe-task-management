import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SAVE_TIMED_OUT, slowSaveNote, withLimit } from './saveGuard'

test('a save that answers in time is passed through, and its own failure is kept', async () => {
  assert.equal(await withLimit(1000, async () => 7), 7)
  await assert.rejects(() => withLimit(1000, async () => { throw new Error('saved by somebody else') }), /somebody else/)
})

test('a save that never answers is given up, and its request is told to stop', async () => {
  let signal: AbortSignal | undefined
  await assert.rejects(() => withLimit(10, s => { signal = s; return new Promise<never>(() => {}) }), { message: SAVE_TIMED_OUT })
  assert.equal(signal?.aborted, true)
  // A request that rejects because it was stopped says the same thing, not "AbortError".
  await assert.rejects(() => withLimit(10, s => new Promise<never>((_, no) => s.addEventListener('abort', () => no(new Error('AbortError'))))), { message: SAVE_TIMED_OUT })
})

test('only a slow save is remarked on, with the time before and after it was sent', () => {
  assert.equal(slowSaveNote(0, 100, 4999), null)
  assert.match(slowSaveNote(1000, 13000, 15000)!, /took 14\.0 s: 12\.0 s before it was sent, 2\.0 s waiting for the server/)
})

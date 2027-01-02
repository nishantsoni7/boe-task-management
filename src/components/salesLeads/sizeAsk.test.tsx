import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import { test } from 'node:test'
import { createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SizeAsk as SizeAskType } from './SizeAsk'

// Styles are left out: a class is its own name.
;(Module as unknown as { _extensions: Record<string, (mod: { exports: unknown }) => void> })._extensions['.css'] = mod => {
  mod.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }
}
const { SizeAsk } = createRequire(import.meta.url)('./SizeAsk') as { SizeAsk: typeof SizeAskType }

const draw = (p: Partial<Parameters<typeof SizeAsk>[0]>) =>
  renderToStaticMarkup(<SizeAsk value={{ n: '', unit: 'seats', unknown: false }} found={false} missing={false} inputRef={createRef()} onChange={() => {}} {...p} />)

test('the question names its units, and says what to do when it was left out', () => {
  const plain = draw({})
  for (const w of ['How big is the project?', 'Seats', 'Rooms', 'Pieces', 'Not known yet']) assert.ok(plain.includes(w), w)
  assert.ok(!plain.includes('role="alert"'))
  assert.match(draw({ missing: true }), /role="alert">Write the number, or press/)
  assert.ok(draw({ found: true }).includes('Taken from your update'))
  assert.ok(!draw({ value: { n: '', unit: 'rooms', unknown: true } }).match(/aria-pressed="true">Rooms/), 'no unit is lit once the size is not known')
})

test('the update box asks before it saves, never after "Not responding", and saves the size first', () => {
  const panel = readFileSync('src/components/salesLeads/WorkPanel.tsx', 'utf8')
  assert.ok(panel.includes('const asking = askSize && !notResponding'))
  const stop = panel.indexOf('if (asking && !count && !size.unknown)'), facts = panel.indexOf('if (count) await updateFacts('), note = panel.indexOf('await addComment(work.supabase')
  assert.ok(stop > 0 && stop < facts && facts < note)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choicesForPi } from './choicesToPi'
import type { QuoteLine } from './math'

const P = '11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.jpg'
const line = (choices: QuoteLine['choices'], is_optional = false) => ({ is_optional, choices }) as Pick<QuoteLine, 'is_optional' | 'choices'>

test('a quotation’s choices go to the PI line with the same number, each area under its own heading', () => {
  const out = choicesForPi([
    line({
      fabric: { source: 'catalog', name: 'HARIBO', code: '105', photo: P, status: 'confirmed', note: 'team only' },
      x_seat: { label: 'Seat', source: 'stock', name: 'SULA', code: '114', ref: 'R:SULA / 114', status: 'to_confirm' },
      x_back: { label: 'Back', source: 'code', name: 'Vienna', code: 'VN-204', supplier: 'D’Decor', status: 'to_confirm' },
    }),
    line({ fabric: { source: 'client', status: 'to_confirm' } }, true), // optional: not on the PI, and takes no number
    line(undefined),
    line({ x_piping: { label: 'Piping', source: 'client', status: 'to_confirm' }, finish: { source: 'other', status: 'to_confirm' } }),
  ])
  assert.deepEqual(out.map(l => l.sequence), ['B001', 'B003'])
  assert.deepEqual(out[0].choices, [
    { heading: 'Fabric', value: 'HARIBO', source: 'catalog', code: '105', supplier: null, ref: null, photo: P },
    { heading: 'Back', value: 'Vienna', source: 'code', code: 'VN-204', supplier: 'D’Decor', ref: null, photo: null },
    { heading: 'Seat', value: 'SULA', source: 'stock', code: '114', supplier: null, ref: 'R:SULA / 114', photo: null },
  ])
  assert.deepEqual(out[1].choices, [{ heading: 'Piping', value: 'Client’s own', source: 'client', code: null, supplier: null, ref: null, photo: null }],
    'a client-supplied fabric with no name still carries; an empty Other choice does not')
})

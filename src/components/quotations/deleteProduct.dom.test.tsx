// Deleting a product asks first, and Undo / Redo go back through several deletes (owner, 26 Dec 2026).
import { mount } from '@/lib/testing/domHarness'
import '@/lib/testing/cssModuleStub'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { DeleteProductDialog, UndoRedo } from './DeleteProduct'
import { NO_STEPS, nextRedo, redoRemove, removeLine, undoRemove } from '@/lib/quotations/removedLines'
import type { QuoteArea, QuoteLine } from '@/lib/quotations/math'

const line = (key: string, over: Partial<QuoteLine> = {}): QuoteLine => ({
  key, area_key: null, name: key, size_text: '', spec: '', material: '', finish: '', category: '', qty_mode: 'fixed', qty: 1, unit_price: 100,
  tax_rate: 18, image_path: null, is_optional: false, client_note: '', internal_note: '', ...over,
})
const area = (key: string, name: string): QuoteArea => ({ key, name, style: '', multiplier: 1, unit_label: 'rooms' })
const keys = (l: QuoteLine[]) => l.map(x => x.key).join('')
const ABCD = ['a', 'b', 'c', 'd'].map(k => line(k))

describe('undo and redo of deleted products', () => {
  test('three deletes, three undos: the same products in the same places; redo deletes them again', () => {
    let at = { lines: ABCD, steps: NO_STEPS }
    for (const k of ['b', 'a', 'd']) at = removeLine(at.lines, [], at.steps, k)!
    assert.equal(keys(at.lines), 'c')
    for (let i = 0; i < 3; i++) at = undoRemove(at.lines, [], at.steps)!
    assert.deepEqual(at.lines, ABCD)
    assert.equal(undoRemove(at.lines, [], at.steps), null)
    for (const left of ['acd', 'cd', 'c']) { at = redoRemove(at.lines, [], at.steps)!; assert.equal(keys(at.lines), left) }
    assert.equal(at.steps.undo.length, 3)
  })
  test('work done after the delete stays, and a new delete ends the redo steps', () => {
    let at = removeLine(ABCD, [], NO_STEPS, 'b')!
    at = undoRemove(at.lines.map(l => (l.key === 'c' ? { ...l, unit_price: 999 } : l)), [], at.steps)!
    assert.equal(keys(at.lines), 'abcd')
    assert.equal(at.lines[2].unit_price, 999)
    assert.equal(removeLine(at.lines, [], at.steps, 'a')!.steps.redo.length, 0)
  })
  test('after a Save (new keys) it returns to its area by name; redo does not guess', () => {
    const at = removeLine([line('a', { area_key: 'x' }), line('b', { area_key: 'y' })], [area('x', 'Lobby'), area('y', 'Bar')], NO_STEPS, 'b')!
    const back = undoRemove([line('a2', { area_key: 'x2' })], [area('x2', 'Lobby'), area('y2', 'Bar')], at.steps)!
    assert.equal(back.lines[1].area_key, 'y2')
    assert.equal(undoRemove([], [area('x2', 'Lobby')], at.steps)!.line.area_key, null, 'its area is gone')
    assert.equal(nextRedo([line('b9')], back.steps), null)
    assert.equal(redoRemove([line('b9')], [], back.steps), null)
  })
})

describe('the question before a delete', () => {
  test('names the product; Keep it, × and Escape delete nothing; Delete product deletes', () => {
    let closed = 0, deleted = 0
    const ui = mount(createElement(DeleteProductDialog, { line: line('a', { name: 'Chair' }), n: 3, url: p => p, onClose: () => { closed++ }, onDelete: () => { deleted++ } }))
    assert.match(ui.text(), /Are you sure you want to delete this product\?3\. Chair/)
    assert.equal(document.activeElement, ui.button('Keep it'), 'Enter by mistake keeps it')
    ui.click(ui.button('Keep it')); ui.click(ui.one('button[aria-label="Close"]')); ui.press('Escape')
    assert.deepEqual([closed, deleted], [3, 0])
    ui.click(ui.button('Delete product'))
    assert.equal(deleted, 1)
    ui.unmount()
  })
  test('the bin only opens the question', () => {
    const src = readFileSync('src/components/quotations/BuilderScreen.tsx', 'utf8')
    assert.ok(src.includes('remove: setRemoving'))
    assert.equal(src.split('removeLine(').length, 2, 'one place deletes: the dialog')
  })
})

describe('the keys', () => {
  test('Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z work on the page, never while typing or behind a window', () => {
    const did: string[] = []
    const props = { undo: line('a'), redo: line('b'), count: 2, disabled: false, onUndo: () => { did.push('undo') }, onRedo: () => { did.push('redo') } }
    const ui = mount(createElement(UndoRedo, props))
    const press = (key: string, over: KeyboardEventInit = {}, el: Element = document.body) => {
      const e = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...over })
      act(() => { el.dispatchEvent(e) })
      return e.defaultPrevented
    }
    assert.ok(press('z') && press('y') && press('Z', { shiftKey: true }))
    assert.deepEqual(did, ['undo', 'redo', 'redo'])
    const box = document.body.appendChild(document.createElement('textarea'))
    assert.equal(press('z', {}, box), false)
    box.remove()
    const win = document.body.appendChild(document.createElement('div')); win.setAttribute('role', 'dialog')
    assert.equal(press('z'), false)
    win.remove()
    ui.render(createElement(UndoRedo, { ...props, disabled: true }))
    assert.equal(press('z'), false)
    ui.render(createElement(UndoRedo, { ...props, undo: null, redo: null, count: 0 }))
    assert.equal(press('z'), false)
    assert.equal(ui.all('button').length, 0)
    assert.equal(did.length, 3)
    ui.unmount()
  })
})

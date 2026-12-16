/**
 * A chosen, not-yet-saved file: small picture + View large for images, View
 * large for PDFs, the row's old icon and nothing extra for anything else.
 * Static markup only, so effects (the local address) do not run.
 *
 * Run:
 *   npm run test:file -- src/components/ui/ChosenFilePreview.test.tsx
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChosenFileThumb, ViewLargeButton, chosenFileKind, chosenFileViewOpen } from './ChosenFilePreview'

const file = (name: string) => new File(['x'], name)

test('kind: images and PDFs can be shown large, other files cannot', () => {
  assert.equal(chosenFileKind('image.png'), 'image')
  assert.equal(chosenFileKind('Photo.JPEG'), 'image')
  assert.equal(chosenFileKind('bill.pdf'), 'pdf')
  assert.equal(chosenFileKind('sheet.xlsx'), null)
  assert.equal(chosenFileKind('noext'), null)
})

test('an image shows a clickable picture in place of the icon', () => {
  const html = renderToStaticMarkup(<ChosenFileThumb file={file('image.png')} fallback={<i>icon</i>} />)
  assert.match(html, /aria-label="View image\.png large"/)
  assert.doesNotMatch(html, /icon/)
})

test('a non-image keeps the row icon', () => {
  assert.equal(renderToStaticMarkup(<ChosenFileThumb file={file('bill.pdf')} fallback={<i>icon</i>} />), '<i>icon</i>')
})

test('View large is offered for images and PDFs only', () => {
  assert.match(renderToStaticMarkup(<ViewLargeButton file={file('a.webp')} />), /View large/)
  assert.match(renderToStaticMarkup(<ViewLargeButton file={file('a.pdf')} />), /View large/)
  assert.equal(renderToStaticMarkup(<ViewLargeButton file={file('a.docx')} />), '')
})

test('no large view is open on the server', () => {
  assert.equal(chosenFileViewOpen(), false)
})

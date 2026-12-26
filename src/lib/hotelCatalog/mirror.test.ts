// Run: npx tsx --test src/lib/hotelCatalog/mirror.test.ts

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MIRROR_INSTRUCTION } from './catalog'
import { mirrorPicture } from './mirror'

/** Red on the left half, blue on the right. */
const halves = () => sharp({ create: { width: 64, height: 32, channels: 3, background: '#0000ff' } })
  .composite([{ input: { create: { width: 32, height: 32, channels: 3, background: '#ff0000' } }, left: 0, top: 0 }]).jpeg().toBuffer()
const leftIsBlue = async (jpeg: Uint8Array) => {
  const { data } = await sharp(jpeg).extract({ left: 8, top: 16, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true })
  return data[2] > 200 && data[0] < 60
}

function fake(files: Map<string, Uint8Array>, insertFails = false) {
  const rows: Record<string, unknown>[] = []
  const bucket = {
    download: async (p: string) => files.has(p) ? { data: new Blob([new Uint8Array(files.get(p)!)]), error: null } : { data: null, error: { message: 'missing' } },
    upload: async (p: string, b: Uint8Array) => { files.set(p, b); return { error: null } },
    remove: async (ps: string[]) => { ps.forEach(p => files.delete(p)); return { error: null } },
    list: async (folder: string) => ({ data: [...files.keys()].filter(k => k.startsWith(`${folder}/`)).map(k => ({ name: k.split('/').pop() })) }),
  }
  const svc = {
    storage: { from: () => bucket },
    from: () => ({ insert: (row: Record<string, unknown>) => ({ select: () => ({ single: async () => {
      if (insertFails) return { data: null, error: { message: 'no' } }
      rows.push(row); return { data: row, error: null }
    } }) }) }),
  } as unknown as SupabaseClient
  return { svc, rows }
}

test('a mirrored picture is a new version turned left to right, with its 4K picture; the first is kept', async () => {
  const jpeg = await halves()
  const files = new Map<string, Uint8Array>([['c/a.jpg', jpeg], ['c/final/a.jpg', jpeg]])
  const { svc, rows } = fake(files)
  const row = await mirrorPicture(svc, 'c', { id: 'a', piece: 'bed_king', storage_path: 'c/a.jpg', sizes: { x: 1 } }, 'u')
  assert.ok(row)
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].parent_id, rows[0].instruction, rows[0].piece, rows[0].sizes], ['a', MIRROR_INSTRUCTION, 'bed_king', { x: 1 }])
  assert.equal(await leftIsBlue(files.get('c/a.jpg')!), false, 'the first picture is untouched')
  assert.equal(await leftIsBlue(files.get(row.storage_path)!), true)
  assert.equal(await leftIsBlue(files.get(`c/final/${row.id}.jpg`)!), true)
})

test('a row that cannot be saved leaves no file behind', async () => {
  const files = new Map<string, Uint8Array>([['c/a.jpg', await halves()]])
  assert.equal(await mirrorPicture(fake(files, true).svc, 'c', { id: 'a', piece: 'bedside', storage_path: 'c/a.jpg', sizes: null }, 'u'), null)
  assert.deepEqual([...files.keys()], ['c/a.jpg'])
})

test('the route mirrors before the picture model and the credits, and never a locked picture or a room', () => {
  const route = readFileSync('src/app/api/image-editor/catalog/collections/[id]/generate/route.ts', 'utf8')
  const start = route.indexOf("if (mode === 'mirror') {")
  const block = route.slice(start, route.indexOf('process.env.FAL_KEY'))
  assert.ok(start > 0 && start < route.indexOf('process.env.FAL_KEY'))
  for (const words of ['collection.locked_picture_id', 'pieceIsLocked', 'roomOf(source.piece)', ".eq('collection_id', id)"]) assert.ok(block.includes(words), words)
  assert.ok(!block.includes('spendCredits'))
})

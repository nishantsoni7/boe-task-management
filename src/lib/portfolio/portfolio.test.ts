import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cityOptions, coverOf, filterProjects, metaLine, parseNames, toRow, type Project } from './portfolio'

const project = (over: Partial<Project>): Project => ({
  id: 'x', name: 'A', city: null, category: null, year: null, order_number: null,
  client_allows: 'not_asked', showcase: false, on_website: false, notes: null, portfolio_photos: [], ...over,
})
const none = { q: '', city: '', category: '', year: '', showcase: '', website: '' }

describe('portfolio filters', () => {
  const list = [
    project({ name: 'Orchid', city: 'Mysore', category: 'hotel', year: 2025, showcase: true, on_website: true }),
    project({ name: 'Darza', city: 'mysore', category: 'resort', order_number: 'S-101' }),
  ]

  test('city ignores capitals and every filter narrows', () => {
    assert.deepEqual(cityOptions(list), ['Mysore'])
    assert.equal(filterProjects(list, none).length, 2)
    assert.equal(filterProjects(list, { ...none, city: 'Mysore' }).length, 2)
    assert.equal(filterProjects(list, { ...none, city: 'Mysore', category: 'resort' })[0].name, 'Darza')
    assert.equal(filterProjects(list, { ...none, q: 's-101' })[0].name, 'Darza')
    assert.equal(filterProjects(list, { ...none, year: '2025', showcase: '1' })[0].name, 'Orchid')
    assert.equal(filterProjects(list, { ...none, website: 'yes' })[0].name, 'Orchid')
    assert.equal(filterProjects(list, { ...none, website: 'no' })[0].name, 'Darza')
  })

  test('the cover is the first site photo, and blanks become null', () => {
    const photo = (id: string, kind: 'site' | 'factory', created_at: string) => ({ id, kind, path: id, created_at })
    assert.equal(coverOf(project({ portfolio_photos: [photo('f', 'factory', '1'), photo('s', 'site', '2')] }))?.id, 's')
    assert.equal(coverOf(project({})), null)
    assert.equal(metaLine(list[0]), 'Mysore · Hotel · 2025')
    const form = new FormData()
    form.set('name', ' Cafe ')
    form.set('city', ' ')
    assert.deepEqual(toRow(form), {
      name: 'Cafe', city: null, category: null, year: null, order_number: null,
      client_allows: 'not_asked', showcase: false, on_website: false, notes: null,
    })
  })
})

describe('a pasted list', () => {
  test('reads name and city, and skips what is already there', () => {
    const have = [{ name: 'Orchid', city: 'Mysore' }]
    const { rows, skipped } = parseNames('orchid\nOrchid, Tezpur\r\n\nLoki\tBangalore\nloki, bangalore\nSalt, Pepper, Goa', have)
    assert.deepEqual(rows, [
      { name: 'Orchid', city: 'Tezpur' }, { name: 'Loki', city: 'Bangalore' }, { name: 'Salt, Pepper', city: 'Goa' },
    ])
    assert.equal(skipped, 2)
  })
})

describe('the database keeps the access rules', () => {
  const sql = readFileSync('supabase/migrations/20271080000000_portfolio_projects.sql', 'utf8')

  test('private bucket, both tables behind the module gate, no project delete', () => {
    assert.match(sql, /'portfolio-photos', 'portfolio-photos', false/)
    assert.equal((sql.match(/as restrictive for all to authenticated/g) ?? []).length, 2)
    assert.doesNotMatch(sql, /for delete[^;]*portfolio_projects|grant delete on public\.portfolio_projects/)
  })
})

// Announcements — the pure rules the screens share.
// Run: npx tsx --test src/lib/announcements.test.ts
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  indiaDate, addDays, defaultAnnouncementWindow, announcementStatus, bannerContent,
  validateAnnouncementFile, announcementFileType, buildAnnouncementFilePath, announcementFileKind, announcementFileCount,
  announcementErrorMessage, validateAnnouncementDraft, announcementSummaryFromBody, announcementActivityCleared, summariseViews,
  ANNOUNCEMENT_BANNER_MAX_ROWS, ANNOUNCEMENT_FILE_ACCEPT, ANNOUNCEMENT_FILE_TYPES, ANNOUNCEMENT_LIMITS, ANNOUNCEMENT_MAX_FILES,
  type AnnouncementFileType, type MyAnnouncement,
} from './announcements'

const mk = (id: string, read = false): MyAnnouncement => ({
  id, title: `T${id}`, summary: `S${id}`, body: 'b', starts_on: '2026-10-01', ends_on: '2026-10-15',
  attachments: [],
  created_at: '2026-10-01T00:00:00Z', read_at: read ? '2026-10-02T00:00:00Z' : null,
})

describe('India dates', () => {
  test('the day turns at IST midnight (18:30 UTC), not UTC midnight', () => {
    assert.equal(indiaDate(new Date('2026-10-09T18:29:59Z')), '2026-10-09')
    assert.equal(indiaDate(new Date('2026-10-09T18:30:00Z')), '2026-10-10')
  })

  test('a new announcement defaults to 15 days, counting the start day', () => {
    const w = defaultAnnouncementWindow(new Date('2026-09-25T05:00:00Z'))
    assert.deepEqual(w, { startsOn: '2026-09-25', endsOn: '2026-10-09' })
  })

  test('addDays crosses month ends', () => {
    assert.equal(addDays('2026-09-30', 1), '2026-10-01')
    assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  })
})

describe('status — the same rule as announcement_is_live', () => {
  const a = { starts_on: '2026-10-01', ends_on: '2026-10-15', ended_at: null }
  test('both ends inclusive', () => {
    assert.equal(announcementStatus(a, '2026-10-01'), 'active')
    assert.equal(announcementStatus(a, '2026-10-15'), 'active')
  })
  test('before, after and ended early', () => {
    assert.equal(announcementStatus(a, '2026-09-30'), 'scheduled')
    assert.equal(announcementStatus(a, '2026-10-16'), 'expired')
    assert.equal(announcementStatus({ ...a, ended_at: '2026-10-05T10:00:00Z' }, '2026-10-05'), 'ended')
  })
})

describe('views: kept until 15 days after the last day (same rule as announcement_activity_cleared)', () => {
  test('counted from the end date; the 15th day after it is still kept', () => {
    const a = { ends_on: '2026-12-01', ended_at: null }
    assert.equal(announcementActivityCleared(a, '2026-12-16'), false)
    assert.equal(announcementActivityCleared(a, '2026-12-17'), true)
  })
  test('ended early counts from the India day it was ended, not the UTC day', () => {
    // 00:30 IST on 2 Dec is 1 Dec in UTC.
    const a = { ends_on: '2026-12-31', ended_at: '2026-12-01T19:00:00Z' }
    assert.equal(announcementActivityCleared(a, '2026-12-17'), false)
    assert.equal(announcementActivityCleared(a, '2026-12-18'), true)
  })
  test('ended after its end date still counts from the end date', () => {
    assert.equal(announcementActivityCleared({ ends_on: '2026-12-01', ended_at: '2026-12-10T05:00:00Z' }, '2026-12-17'), true)
  })
  test('one person: how many openings, first and last; null when never opened', () => {
    const views = [
      { user_id: 'a', viewed_at: '2026-12-14T10:00:00+00:00' },
      { user_id: 'b', viewed_at: '2026-12-14T09:00:00+00:00' },
      { user_id: 'a', viewed_at: '2026-12-13T08:00:00+00:00' },
      { user_id: 'a', viewed_at: '2026-12-15T07:00:00+00:00' },
    ]
    assert.deepEqual(summariseViews(views, 'a'), { count: 3, first: '2026-12-13T08:00:00+00:00', last: '2026-12-15T07:00:00+00:00' })
    assert.deepEqual(summariseViews(views, 'b'), { count: 1, first: '2026-12-14T09:00:00+00:00', last: '2026-12-14T09:00:00+00:00' })
    assert.equal(summariseViews(views, 'c'), null)
  })
})

describe('the banner shows unread only, compactly', () => {
  test('nothing when everything is acknowledged', () => {
    assert.equal(bannerContent([mk('1', true), mk('2', true)]).unread.length, 0)
  })
  test('several unread become one block of at most three rows plus a count of the rest', () => {
    const c = bannerContent([mk('1'), mk('2', true), mk('3'), mk('4'), mk('5'), mk('6')])
    assert.equal(c.unread.length, 5)
    assert.equal(c.shown.length, ANNOUNCEMENT_BANNER_MAX_ROWS)
    assert.equal(c.more, 2)
    assert.ok(c.shown.every(a => !a.read_at))
  })
})

describe('the files: up to 10, PDF, Word, Excel, PowerPoint or pictures', () => {
  const MB = 1024 * 1024
  test('mirrors the bucket: the allowed types, non-empty, under 10 MB each', () => {
    for (const [name, type] of [
      ['g.pdf', 'application/pdf'], ['G.PDF', ''], ['p.jpg', 'image/jpeg'], ['P.JPEG', ''], ['p.png', 'image/png'],
      ['p.webp', 'image/webp'], ['d.doc', 'application/msword'], ['d.docx', ''], ['s.xls', 'application/vnd.ms-excel'],
      ['s.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], ['s.csv', 'text/csv'],
      // Windows often reports a .csv as an Excel file.
      ['s.csv', 'application/vnd.ms-excel'], ['k.ppt', ''], ['k.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    ]) assert.equal(validateAnnouncementFile({ name, size: 1000, type }), null, `${name} ${type}`)
    assert.match(validateAnnouncementFile({ name: 'g.pdf', size: 0, type: 'application/pdf' })!, /g\.pdf is empty/)
    assert.match(validateAnnouncementFile({ name: 'p.png', size: 10 * MB + 1, type: 'image/png' })!, /p\.png is over 10 MB/)
    for (const [name, type] of [
      ['p.gif', 'image/gif'], ['p.heic', ''], ['m.xlsm', ''], ['m.docm', 'application/vnd.ms-word.document.macroEnabled.12'],
      ['run.exe', 'application/x-msdownload'], ['noext', ''],
      // An extension cannot launder a reported type the bucket refuses.
      ['g.png', 'image/svg+xml'],
    ]) assert.match(validateAnnouncementFile({ name, size: 10, type })!, /cannot be attached/, `${name} ${type}`)
  })

  test('the upload type follows the reported type, else the extension', () => {
    assert.equal(announcementFileType({ name: 'x.pdf', type: 'image/png' }), 'image/png')
    assert.equal(announcementFileType({ name: 'x.jpeg', type: '' }), 'image/jpeg')
    assert.equal(announcementFileType({ name: 'x.XLSX', type: '' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    assert.equal(announcementFileType({ name: 'noext', type: '' }), null)
  })

  test('the picker offers every type and every ending', () => {
    for (const t of Object.keys(ANNOUNCEMENT_FILE_TYPES)) assert.ok(ANNOUNCEMENT_FILE_ACCEPT.split(',').includes(t), t)
    for (const e of ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.ppt', '.pptx']) {
      assert.ok(ANNOUNCEMENT_FILE_ACCEPT.split(',').includes(e), e)
    }
  })

  test('the object key has the shape the storage policies accept', () => {
    const id = '0f6692f7-1111-4222-8333-444455556666'
    // The same pattern as public.announcement_file_announcement_id() since 20271012000000.
    const policyKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+\.(pdf|jpg|jpeg|png|webp|doc|docx|xls|xlsx|csv|ppt|pptx)$/
    for (const type of Object.keys(ANNOUNCEMENT_FILE_TYPES) as AnnouncementFileType[]) {
      const path = buildAnnouncementFilePath(id, { name: 'Any Name.bin', type })
      assert.match(path, policyKey, type)
      assert.ok(path.startsWith(`${id}/`))
      assert.ok(!path.includes('Any Name'), 'the stored name is generated')
    }
    // The file's own ending is kept when it matches its type; otherwise the type's.
    assert.match(buildAnnouncementFilePath(id, { name: 'a.JPEG', type: 'image/jpeg' }), /\.jpeg$/)
    assert.match(buildAnnouncementFilePath(id, { name: 'a.png', type: 'image/jpeg' }), /\.jpg$/)
    assert.match(buildAnnouncementFilePath(id, { name: 'a.csv', type: 'text/csv' }), /\.csv$/)
    assert.match(buildAnnouncementFilePath(id, { name: 'a.csv', type: 'application/vnd.ms-excel' }), /\.xls$/)
  })

  test('the page shows a picture inline, opens a PDF and downloads the rest', () => {
    assert.equal(announcementFileKind('a/1_x.jpg'), 'picture')
    assert.equal(announcementFileKind('a/1_x.jpeg'), 'picture')
    assert.equal(announcementFileKind('a/1_x.webp'), 'picture')
    assert.equal(announcementFileKind('a/1_x.pdf'), 'pdf')
    for (const e of ['doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx']) assert.equal(announcementFileKind(`a/1_x.${e}`), 'download')
    assert.equal(announcementFileCount(1), '1 file')
    assert.equal(announcementFileCount(3), '3 files')
    assert.equal(ANNOUNCEMENT_MAX_FILES, 10)
  })
})

describe('errors and form validation', () => {
  test('the database message is shown; anything else is generic', () => {
    assert.equal(
      announcementErrorMessage({ message: 'ANNOUNCEMENT_NO_RECIPIENTS: choose at least one person to show this announcement to' }),
      'choose at least one person to show this announcement to')
    assert.equal(announcementErrorMessage({ message: 'duplicate key value violates…' }, 'X'), 'X')
    assert.equal(announcementErrorMessage(null, 'X'), 'X')
  })

  const ok = { title: 't', body: 'b', startsOn: '2026-10-01', endsOn: '2026-10-15', recipientIds: ['u'] }
  test('a complete draft passes; there is no summary box to fill', () => {
    assert.equal(validateAnnouncementDraft(ok, '2026-10-01'), null)
  })

  test('the summary is written from the full text: one line, at most 280 characters, an emoji never split', () => {
    assert.equal(announcementSummaryFromBody('  Dear team,\n\nDispatch   moves to Monday. '), 'Dear team, Dispatch moves to Monday.')
    const long = announcementSummaryFromBody('a'.repeat(400))
    assert.equal(Array.from(long).length, ANNOUNCEMENT_LIMITS.summary)
    assert.ok(long.endsWith('…'))
    // 279 code points before the cut, the last of them an emoji: kept whole.
    const emoji = announcementSummaryFromBody('a'.repeat(278) + '🤝' + 'b'.repeat(50))
    assert.equal(emoji, 'a'.repeat(278) + '🤝…')
    assert.equal(announcementSummaryFromBody('Short.'), 'Short.')
  })
  test('named recipients are required — it is never shown to everyone by default', () => {
    assert.match(validateAnnouncementDraft({ ...ok, recipientIds: [] }, '2026-10-01')!, /at least one person/)
  })
  test('dates: end before start, and a past end unless editing', () => {
    assert.match(validateAnnouncementDraft({ ...ok, endsOn: '2026-09-30' }, '2026-09-01')!, /on or after/)
    assert.match(validateAnnouncementDraft(ok, '2026-10-16')!, /already passed/)
    assert.equal(validateAnnouncementDraft(ok, '2026-10-16', { allowPastEnd: true }), null)
  })
})

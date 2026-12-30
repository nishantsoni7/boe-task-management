// BOE One service worker - phone alerts only.
//
// It shows a notification when a push arrives, opens the right screen when it is
// tapped, and answers Approve and Reject on an attendance request. There is deliberately NO fetch
// handler and NO cache, so this file can never serve a stale copy of the app.
//
// What the banner says is decided by src/lib/push/pushPolicy.ts (the lock screen is
// public); the screen the tap opens is behind the normal sign-in.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const ICON = '/brand/icons/icon-192.png'
// Android draws the badge from its transparency alone: a full square icon shows as a white block.
const BADGE = '/brand/icons/badge-96.png'

function openScreen(path) {
  const target = new URL(path || '/', self.location.origin).href
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const client = windows.find((w) => new URL(w.url).origin === self.location.origin && 'focus' in w)
    if (!client) return self.clients.openWindow(target)
    // A window this worker does not control refuses navigate(): open a new one rather than nothing.
    return client.focus()
      .then((focused) => ('navigate' in focused ? focused.navigate(target) : focused))
      .catch(() => self.clients.openWindow(target))
  })
}

// Permission only; the salary stays on the normal rule. The server checks who is signed in and every other rule.
async function approve(notification) {
  const { request, url } = notification.data
  // No answer is not a refusal: the approval may have arrived. Say so, never "not approved".
  let title = 'Please check this request'
  let answer = 'BOE One did not answer. Tap to see if it was approved.'
  let ok = false
  try {
    const res = await fetch('/api/attendance-requests/' + request + '/approve-from-alert', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'x-boe-alert': '1' },
      signal: AbortSignal.timeout(20000),
    })
    ok = res.ok
    const body = await res.json().catch(() => ({}))
    title = ok ? 'Approved' : 'Not approved yet'
    answer = ok ? notification.title : res.status === 401 ? 'Sign in to BOE One to decide this.' : body.error || 'Tap to open the request.'
  } catch {
    // The words above stand.
  }
  return self.registration.showNotification(title, {
    body: answer,
    tag: notification.tag,
    silent: ok,
    icon: ICON,
    badge: BADGE,
    data: { url },
  })
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  // A push MUST show something (iOS cancels the subscription otherwise).
  const title = typeof data.title === 'string' && data.title ? data.title : 'BOE One'
  const body = typeof data.body === 'string' && data.body ? data.body : 'Open BOE One to see what needs you.'
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/'
  const request = typeof data.request === 'string' && UUID.test(data.request) ? data.request : null
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      renotify: true,
      icon: ICON,
      badge: BADGE,
      data: { url, request },
      actions: request ? [{ action: 'approve', title: 'Approve' }, { action: 'reject', title: 'Reject' }] : [],
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  const { notification, action } = event
  notification.close()
  const { url, request } = notification.data || {}
  if (action === 'approve' && request) event.waitUntil(approve(notification))
  // Rejecting needs a reason, so it opens the request with the reasons showing.
  else if (action === 'reject' && request) event.waitUntil(openScreen(url + (url.includes('?') ? '&' : '?') + 'decide=reject'))
  else event.waitUntil(openScreen(url))
})

// The phone version and the full version of BOE One (owner, 2026-12-30: "mobile is just for glancing").
//
// A phone lands on /phone; next.config.ts does that before any page loads. "Open the full version" sets this cookie,
// which switches the redirects off on that phone until "Phone version" is tapped. A computer is never redirected.

export const FULL_VERSION_COOKIE = 'boe_full_version'

/** A phone's browser. A tablet does not say "Mobile", and "Desktop site" in Chrome drops "Android", so both keep the full pages. */
export const PHONE_USER_AGENT = '.*(?:Android.*Mobile|iPhone).*'

const onPhone = {
  has: [{ type: 'header' as const, key: 'user-agent', value: PHONE_USER_AGENT }],
  missing: [{ type: 'cookie' as const, key: FULL_VERSION_COOKIE, value: '1' }],
  permanent: false,
}

/** For next.config.ts. Where the app opens, and where an attendance alert points; the query (?request=) is carried over.
 * `start`: the app was opened, so somebody on the Operations screen goes on to it (PhoneApp). */
export const PHONE_REDIRECTS = [
  { ...onPhone, source: '/', destination: '/phone?start=1' },
  { ...onPhone, source: '/modules', destination: '/phone' },
  {
    ...onPhone,
    source: '/attendance/requests',
    has: [...onPhone.has, { type: 'query' as const, key: 'request' }],
    destination: '/phone/request',
  },
]

const YEAR = 365 * 24 * 60 * 60

export function openFullVersion(path = '/modules') {
  document.cookie = `${FULL_VERSION_COOKIE}=1; path=/; max-age=${YEAR}; samesite=lax`
  window.location.assign(path)
}

export function openPhoneVersion() {
  document.cookie = `${FULL_VERSION_COOKIE}=; path=/; max-age=0; samesite=lax`
  window.location.assign('/phone')
}

export const choseFullVersion = (cookie: string) => cookie.split('; ').includes(`${FULL_VERSION_COOKIE}=1`)

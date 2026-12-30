'use client'

import { useSyncExternalStore } from 'react'
import { choseFullVersion, openPhoneVersion } from '@/lib/phone/fullVersion'

/** The way back, on Modules, only on a phone that chose the full version. */
export function PhoneVersionLink() {
  const shown = useSyncExternalStore(() => () => {}, () => choseFullVersion(document.cookie), () => false)
  if (!shown) return null
  return (
    <p style={{ textAlign: 'center', margin: '20px 0 0' }}>
      <button type="button" className="boe-btn boe-btn-ghost" style={{ minHeight: 44 }} onClick={openPhoneVersion}>Back to the phone version</button>
    </p>
  )
}

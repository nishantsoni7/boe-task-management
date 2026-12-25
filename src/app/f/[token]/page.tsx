import { Suspense } from 'react'
import type { Metadata } from 'next'
import { LoadingScreen } from '@/components/ui/atoms'
import { ClientFinishPage } from '@/components/orders/finishes/ClientFinishPage'

// The client's link. Public on purpose (no session): /api/finishes/[token] returns only what the client was sent.
export const metadata: Metadata = { title: 'Your fabrics and finishes · Best of Exports', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default function ClientFinishes() {
  return <Suspense fallback={<LoadingScreen />}><ClientFinishPage /></Suspense>
}

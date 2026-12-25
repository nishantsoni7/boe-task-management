import { Suspense } from 'react'
import type { Metadata } from 'next'
import { LoadingScreen } from '@/components/ui/atoms'
import { ClientFinishPdf } from '@/components/orders/finishes/ClientFinishPage'

export const metadata: Metadata = { title: 'Your finishes · Best of Exports', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default function ClientFinishesPdf() {
  return <Suspense fallback={<LoadingScreen />}><ClientFinishPdf /></Suspense>
}

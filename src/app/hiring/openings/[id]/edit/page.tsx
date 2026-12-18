'use client'

import { useParams } from 'next/navigation'
import OpeningFormScreen from '@/components/hiring/OpeningFormScreen'

export default function EditOpeningPage() {
  const { id } = useParams<{ id: string }>()
  return <OpeningFormScreen openingId={id} />
}

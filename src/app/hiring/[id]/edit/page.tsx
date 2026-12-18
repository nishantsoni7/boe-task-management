'use client'

import { useParams } from 'next/navigation'
import CandidateFormScreen from '@/components/hiring/CandidateFormScreen'

export default function EditCandidatePage() {
  const { id } = useParams<{ id: string }>()
  return <CandidateFormScreen candidateId={id} />
}

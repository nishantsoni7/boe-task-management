import { AccessScreen } from '@/components/controlCenter/AccessScreen'

// Access, starting from a person. ?employee=<id> opens one, which is how the employee record links here.
export default function AccessByPersonPage() {
  return <AccessScreen by="person" />
}

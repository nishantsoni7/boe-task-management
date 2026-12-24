import { AccessScreen } from '@/components/controlCenter/AccessScreen'

// Access, starting from a module: where the Control Center opens. ?module=<key> opens one.
export default function AccessByModulePage() {
  return <AccessScreen by="module" />
}

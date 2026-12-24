import ModuleGuard from '@/components/layout/ModuleGuard'
import { ModuleSectionGuard } from '@/components/layout/ModuleSectionGuard'
import { IMAGE_EDITOR_MODULE_KEY } from '@/lib/permissions/imageEditor'

// The parent gate, as a route guard.
//
// Same component every other engine-gated module uses, so "may this person open
// the Image Editor" is answered by the function the launcher card asks and the
// two can never drift. Direct navigation without `view` never mounts the page,
// so its queries never fire. The section guard inside it answers the same question for the section on screen.
export default function ImageEditorLayout({ children }: { children: React.ReactNode }) {
  return (
    <ModuleGuard moduleKey={IMAGE_EDITOR_MODULE_KEY}>
      <ModuleSectionGuard moduleKey={IMAGE_EDITOR_MODULE_KEY}>{children}</ModuleSectionGuard>
    </ModuleGuard>
  )
}

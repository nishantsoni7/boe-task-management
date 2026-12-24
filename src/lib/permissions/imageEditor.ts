import type { EffectivePermission } from './types'

/** One spelling of the module key, shared by the routes, the guard and the page. */
export const IMAGE_EDITOR_MODULE_KEY = 'image_editor'

// What a person may do in the Image Editor.
//
//   view                    the module's door: its launcher card and /image-editor.
//   use_studio              Studio Image. `create` = make its pictures (two paid requests a press).
//   use_hotel_catalog       Hotel Catalog. `make_catalog_pictures` = make and change its pictures (paid);
//                           `approve` = lock a design, change the standard sizes, delete a collection.
//   use_fabric_images       Fabric Catalog Images (runs on the person's own computer, free).
//
// THE RULE THIS FILE EXISTS TO STATE: a stored action is dormant until everything above it is on. Control Center
// writes parent and child together, but a stored child without its parent is reachable (an older grant, a script),
// resolve_permission() answers only for the action it is asked about, and these screens have no row level security
// to inherit a gate from. So the page and every route ask for the WHOLE list of actions, never the last one alone.
//
// Admins bypass the engine entirely, matching every other cut-over module.

export type ImageEditorSectionKey = 'use_studio' | 'use_hotel_catalog' | 'use_fabric_images'

/** The sections in menu order. The first one a person holds is where /image-editor opens for them. */
export const IMAGE_EDITOR_SECTIONS: readonly { key: ImageEditorSectionKey; label: string; href: string }[] = [
  { key: 'use_studio', label: 'Studio Image', href: '/image-editor' },
  { key: 'use_hotel_catalog', label: 'Hotel Catalog', href: '/image-editor/catalog' },
  { key: 'use_fabric_images', label: 'Fabric Catalog Images', href: '/image-editor/fabric-catalog' },
]

/** The section a page belongs to, or null for a page that is no section (Picture credits, which checks for itself). */
export function imageEditorSectionAt(pathname: string): ImageEditorSectionKey | null {
  if (pathname === '/image-editor') return 'use_studio'
  return IMAGE_EDITOR_SECTIONS.find(s => s.href !== '/image-editor' && (pathname === s.href || pathname.startsWith(`${s.href}/`)))?.key ?? null
}

/** What each ability needs, all of it. The routes resolve these lists on the server; the pages read them here. */
export const IMAGE_EDITOR_NEEDS = {
  studio: ['view', 'use_studio'],
  studioCreate: ['view', 'use_studio', 'create'],
  catalog: ['view', 'use_hotel_catalog'],
  catalogCreate: ['view', 'use_hotel_catalog', 'make_catalog_pictures'],
  catalogApprove: ['view', 'use_hotel_catalog', 'approve'],
  fabric: ['view', 'use_fabric_images'],
} as const

export type ImageEditorCapabilities = {
  /** May see the launcher card and open the module. */
  canOpen: boolean
  /** The sections this person may open, in menu order. */
  sections: ImageEditorSectionKey[]
  /** Studio Image: may start a generation. */
  canGenerate: boolean
  /** Hotel Catalog: may start a collection and make or change pictures. */
  canMakeCatalog: boolean
  /** Hotel Catalog: may lock and unlock a design, change the standard sizes and delete a collection. */
  canApprove: boolean
}

export const NO_IMAGE_EDITOR_CAPABILITIES: ImageEditorCapabilities = {
  canOpen: false, sections: [], canGenerate: false, canMakeCatalog: false, canApprove: false,
}

export function deriveImageEditorCapabilities(
  role: string | null | undefined,
  permissions: readonly EffectivePermission[],
): ImageEditorCapabilities {
  // A missing role means the profile read failed, not that the caller is an
  // ordinary employee. Fail closed, exactly as canAccessManagementModule does.
  if (!role) return NO_IMAGE_EDITOR_CAPABILITIES

  const holds = (needs: readonly string[]) =>
    role === 'admin' || needs.every(key => permissions.some(p => p.actionKey === key && p.allowed))

  return {
    canOpen: holds(['view']),
    sections: IMAGE_EDITOR_SECTIONS.map(s => s.key).filter(key => holds(['view', key])),
    canGenerate: holds(IMAGE_EDITOR_NEEDS.studioCreate),
    canMakeCatalog: holds(IMAGE_EDITOR_NEEDS.catalogCreate),
    canApprove: holds(IMAGE_EDITOR_NEEDS.catalogApprove),
  }
}

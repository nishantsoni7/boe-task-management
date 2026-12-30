import type { EffectivePermission } from './types'

/** One spelling of the module key, shared by the routes, the guard and the pages. */
export const CATALOG_MANAGER_MODULE_KEY = 'catalog_manager'

// What a person may do in the Catalog Manager (owner, 30 Dec 2026: every catalogue is managed from here).
//
//   view                    the module's door: its launcher card and /catalog-manager.
//   use_product_catalogues  Product catalogues. `create` = add a product and its photos; `edit` = everything else.
//                           Enforced by the tables' own rules (catalog_manager_can, 20271092000000).
//   use_hotel_catalog       Hotel Catalog. `make_catalog_pictures` = make and change its pictures (paid);
//                           `approve` = lock a design, change the standard sizes, delete a collection.
//                           Enforced by its routes (authorizeCatalogCaller); its tables are closed to the browser.
//
// A stored action is dormant until everything above it is on, so the pages and every route ask for the WHOLE list.
// Administrators bypass the engine, as in every other module.

export type CatalogManagerSectionKey = 'use_product_catalogues' | 'use_hotel_catalog'

/** The sections in menu order. The first one a person holds is where /catalog-manager opens for them. */
export const CATALOG_MANAGER_SECTIONS: readonly { key: CatalogManagerSectionKey; label: string; href: string }[] = [
  { key: 'use_product_catalogues', label: 'Product catalogues', href: '/catalog-manager' },
  { key: 'use_hotel_catalog', label: 'Hotel Catalog', href: '/catalog-manager/hotel' },
]

/** What each Hotel Catalog ability needs, all of it. The routes resolve these lists on the server. */
export const HOTEL_CATALOG_NEEDS = {
  open: ['view', 'use_hotel_catalog'],
  make: ['view', 'use_hotel_catalog', 'make_catalog_pictures'],
  approve: ['view', 'use_hotel_catalog', 'approve'],
} as const

/** Hotel Catalog: what the page may offer. The routes decide again on the server. */
export function deriveHotelCatalogCapabilities(
  role: string | null | undefined,
  permissions: readonly EffectivePermission[],
): { canMakeCatalog: boolean; canApprove: boolean } {
  // A missing role means the profile read failed, not that the caller is an ordinary employee: fail closed.
  const holds = (needs: readonly string[]) =>
    !!role && (role === 'admin' || needs.every(key => permissions.some(p => p.actionKey === key && p.allowed)))
  return { canMakeCatalog: holds(HOTEL_CATALOG_NEEDS.make), canApprove: holds(HOTEL_CATALOG_NEEDS.approve) }
}

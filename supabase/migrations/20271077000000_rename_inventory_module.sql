-- The Inventory module is shown as "Stock & Materials" (owner, 27 Dec 2026). Names only: the key 'inventory',
-- the /inventory links, grants and row rules are unchanged.
-- Rollback: set both names back to 'Inventory' and the old description from 20270313000000.
update public.app_modules
   set module_name = 'Stock & Materials', description = 'Furniture stock for sale, booking requests, and the fabrics and finishes BOE offers.'
 where module_key = 'inventory';
update public.permission_modules
   set display_name = 'Stock & Materials', description = 'Furniture stock for sale, booking requests, and the fabrics and finishes BOE offers.'
 where module_key = 'inventory';

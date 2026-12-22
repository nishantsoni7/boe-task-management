-- The Incentives module is renamed "My Role & Pay" (owner, 22 Dec 2026). Names only: the key, routes and grants stay.
update public.app_modules set module_name = 'My Role & Pay' where module_key = 'incentives';
update public.permission_modules set display_name = 'My Role & Pay' where module_key = 'incentives';

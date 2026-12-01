-- The store-admin 'administrator' role is retired: its holders become the store owner (super_admin). Safe to re-run.
UPDATE public.admins SET role = 'super_admin' WHERE role = 'administrator';

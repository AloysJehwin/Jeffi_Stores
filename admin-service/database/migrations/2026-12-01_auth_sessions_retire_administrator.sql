-- The store-admin 'administrator' role is retired: live admin sessions that carry it become super_admin. Safe to re-run.
UPDATE public.auth_sessions SET role = 'super_admin' WHERE principal_type = 'admin' AND role = 'administrator';

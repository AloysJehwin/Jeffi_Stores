-- phone_verified stands for the number the shopper proved. Saving another number used to keep the mark; the code no
-- longer does that, and this clears the marks left over: the number changed after it was verified, or the mark is
-- older than the change log, so nobody can tell. Those shoppers verify their number again. Safe to re-run.
UPDATE public.users u
SET phone_verified = false, phone_verified_at = NULL
WHERE u.phone_verified
  AND (
    u.phone_verified_at IS NULL
    OR u.phone_verified_at < COALESCE(
      (SELECT min(l.created_at) FROM public.admin_audit_log l WHERE l.entity_type = 'users' AND l.metadata ? 'auto'),
      'infinity'
    )
    OR EXISTS (
      SELECT 1 FROM public.admin_audit_log l
      WHERE l.entity_type = 'users' AND l.entity_id = u.id::text AND l.diff ? 'phone' AND l.created_at > u.phone_verified_at
    )
  );

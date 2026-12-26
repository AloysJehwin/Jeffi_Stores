-- site_studio_sessions: a store's site design is paid for in the wizard's Your site step from now on. Owners told before
-- that it comes free keep it (free_promised_at, lib/site-studio/allowance.ts): the AI builds it once their plan is paid,
-- or the setup applies the default theme. The schema diff adds the column. Flagship only. Safe to run twice: a second
-- run finds the first one's promises and takes nobody who came after it.
UPDATE public.site_studio_sessions
   SET free_promised_at = now()
 WHERE product = 'store' AND free_used_at IS NULL AND design_paid_at IS NULL AND free_promised_at IS NULL
   AND created_at < COALESCE((SELECT min(p.free_promised_at) FROM public.site_studio_sessions p), now());

-- The same for owners without a studio yet: they saw the wizard's gift card (studioGiftSeen on the draft), or their
-- application is waiting for its store.
INSERT INTO public.site_studio_sessions (owner_id, product, free_promised_at)
SELECT d.owner_id, 'store', now()
  FROM public.onboarding_drafts d
 WHERE d.created_at < COALESCE((SELECT min(p.free_promised_at) FROM public.site_studio_sessions p), now())
   AND (d.data->>'studioGiftSeen' = 'true'
        OR (d.status = 'submitted' AND EXISTS (
              SELECT 1 FROM public.owner_tenants ot JOIN public.tenants t ON t.id = ot.tenant_id
               WHERE ot.owner_id = d.owner_id
                 AND (t.status IN ('pending_approval', 'awaiting_payment', 'provisioning') OR t.store_request IS NOT NULL))))
   AND NOT EXISTS (SELECT 1 FROM public.site_studio_sessions s WHERE s.owner_id = d.owner_id AND s.product = 'store')
ON CONFLICT DO NOTHING;

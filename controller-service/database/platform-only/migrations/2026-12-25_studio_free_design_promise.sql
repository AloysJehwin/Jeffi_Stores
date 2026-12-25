-- site_studio_sessions: a store's site design is paid for in the wizard's Your site step from now on. Owners who had
-- already started a store's studio were told the AI builds it free once their plan is paid; free_promised_at keeps
-- that for them (lib/site-studio/allowance.ts). The schema diff adds the column. Flagship only. Safe to run twice.
UPDATE public.site_studio_sessions
   SET free_promised_at = now()
 WHERE product = 'store' AND free_used_at IS NULL AND design_paid_at IS NULL AND free_promised_at IS NULL;

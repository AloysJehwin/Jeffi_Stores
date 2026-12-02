-- AI is charged at our cost plus one margin (platform_infra 'ai_pricing', default 200% = 3×), so the price list's
-- price_inr becomes cost_inr × that factor for every row. Reads the saved margin, so a re-run is a no-op.
UPDATE public.ai_price_list
   SET price_inr = round(cost_inr * (1 + COALESCE(
         (SELECT (value::jsonb ->> 'marginPct')::numeric FROM public.platform_infra WHERE key = 'ai_pricing'), 200) / 100), 4),
       updated_at = now()
 WHERE price_inr IS DISTINCT FROM round(cost_inr * (1 + COALESCE(
         (SELECT (value::jsonb ->> 'marginPct')::numeric FROM public.platform_infra WHERE key = 'ai_pricing'), 200) / 100), 4);

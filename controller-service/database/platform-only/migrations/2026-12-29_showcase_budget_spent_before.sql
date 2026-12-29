-- site_studio_sessions: a Showcase site's AI has one budget from now on (lib/showcase-builder/budget.ts), counted on
-- spent_inr. What a site made before it spent there (its old free design) is set aside once, so its budget starts at
-- zero. The schema diff adds the column. Flagship only. Safe to run twice: the first run marks every Showcase studio
-- there was, so a second one finds none made before them.
UPDATE public.site_studio_sessions
   SET spent_before_inr = spent_inr
 WHERE product = 'showcase' AND spent_before_inr IS NULL
   AND created_at <= COALESCE((SELECT max(p.created_at) FROM public.site_studio_sessions p WHERE p.spent_before_inr IS NOT NULL), now());

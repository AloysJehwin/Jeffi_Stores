-- A shopper a workflow writes to has no business name. The column was made optional in the schema files only: a release
-- never changes a column that exists.
ALTER TABLE public.outreach_contacts ALTER COLUMN business_name DROP NOT NULL;

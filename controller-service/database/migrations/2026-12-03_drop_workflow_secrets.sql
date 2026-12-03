-- Workflow secrets now come only from the platform's secrets (WORKFLOW_SECRET_<NAME>). Safe to run twice.
DROP TABLE IF EXISTS public.workflow_secrets;

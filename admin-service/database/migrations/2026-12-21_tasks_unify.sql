-- One task model. CRM follow-ups and auto-tasks (customer_tasks) and team-hub hand-offs (team_tasks) become issues in
-- the default project (tasks), keeping their ids so notification and activity links still resolve; numbers follow
-- creation order. A team task's shared record becomes a task_records row (a customer one sets user_id), an auto-task
-- whose source is an order gets that order linked, reporters and assignees watch, and each issue starts its history
-- with "created". The old tables are dropped once every row is copied. Safe to run twice.

DO $$
DECLARE
  pid uuid;
  n_old int;
  n_new int;
BEGIN
  IF to_regclass('public.tasks') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public.customer_tasks') IS NULL AND to_regclass('public.team_tasks') IS NULL THEN
    RETURN;
  END IF;
  pid := public.task_default_project();

  IF to_regclass('public.customer_tasks') IS NOT NULL THEN
    INSERT INTO public.tasks (id, project_id, title, description, status, priority, assigned_to, created_by, due_date, user_id,
                              source_kind, source_ref_id, auto_created, completed_at, completed_by, created_at, updated_at)
    SELECT id, pid, title, description, status, priority, assigned_to, created_by, due_date, user_id,
           source_kind, source_ref_id, auto_created, completed_at, completed_by, created_at, updated_at
      FROM public.customer_tasks
     ORDER BY created_at, id
    ON CONFLICT (id) DO NOTHING;
    IF to_regclass('public.orders') IS NOT NULL THEN
      INSERT INTO public.task_records (task_id, kind, record_id)
      SELECT t.id, 'order', o.id
        FROM public.customer_tasks c
        JOIN public.tasks t ON t.id = c.id
        JOIN public.orders o ON o.id::text = c.source_ref_id
       WHERE c.auto_created
      ON CONFLICT DO NOTHING;
    END IF;
    SELECT count(*) INTO n_old FROM public.customer_tasks;
    SELECT count(*) INTO n_new FROM public.tasks t WHERE EXISTS (SELECT 1 FROM public.customer_tasks c WHERE c.id = t.id);
    IF n_new < n_old THEN
      RAISE EXCEPTION 'tasks_unify: copied % of % customer_tasks rows', n_new, n_old;
    END IF;
    DROP TABLE public.customer_tasks;
  END IF;

  IF to_regclass('public.team_tasks') IS NOT NULL THEN
    INSERT INTO public.tasks (id, project_id, title, description, status, assigned_to, created_by, due_at, channel_id, message_id,
                              completed_at, completed_by, created_at, updated_at)
    SELECT id, pid, title, notes, CASE status WHEN 'done' THEN 'completed' ELSE 'pending' END, assignee_id, created_by, due_at,
           channel_id, message_id, completed_at, completed_by, created_at, updated_at
      FROM public.team_tasks
     ORDER BY created_at, id
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.task_records (task_id, kind, record_id, created_by)
    SELECT id, record_kind, record_id, created_by
      FROM public.team_tasks
     WHERE record_kind IS NOT NULL AND record_id IS NOT NULL AND record_kind <> 'customer'
    ON CONFLICT DO NOTHING;
    UPDATE public.tasks t SET user_id = tt.record_id
      FROM public.team_tasks tt
     WHERE tt.id = t.id AND tt.record_kind = 'customer' AND t.user_id IS NULL
       AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = tt.record_id);
    SELECT count(*) INTO n_old FROM public.team_tasks;
    SELECT count(*) INTO n_new FROM public.tasks t WHERE EXISTS (SELECT 1 FROM public.team_tasks tt WHERE tt.id = t.id);
    IF n_new < n_old THEN
      RAISE EXCEPTION 'tasks_unify: copied % of % team_tasks rows', n_new, n_old;
    END IF;
    DROP TABLE public.team_tasks;
  END IF;

  INSERT INTO public.task_watchers (task_id, admin_id)
  SELECT id, assigned_to FROM public.tasks WHERE assigned_to IS NOT NULL
  UNION
  SELECT id, created_by FROM public.tasks WHERE created_by IS NOT NULL
  ON CONFLICT DO NOTHING;
  INSERT INTO public.task_activity (task_id, actor_id, kind, created_at)
  SELECT t.id, t.created_by, 'created', t.created_at
    FROM public.tasks t
   WHERE NOT EXISTS (SELECT 1 FROM public.task_activity a WHERE a.task_id = t.id);
END
$$;

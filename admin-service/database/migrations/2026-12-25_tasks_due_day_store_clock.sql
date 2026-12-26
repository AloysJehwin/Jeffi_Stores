-- The tasks trigger's due day on the store's clock (admin-service/database/functions.sql) on a database the schema diff
-- brought up to date: the diff never replaces a function. After 2026-12-23_store_region_functions, which creates
-- store_tz(). Same definition as the schema file; safe to run twice.

CREATE OR REPLACE FUNCTION public.tasks_before_write() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
  cat text;
  cur_cat text;
  same boolean;
  legacy_led boolean := false;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.project_id IS NULL THEN
    NEW.project_id := public.task_default_project();
  END IF;
  IF TG_OP = 'INSERT' OR NEW.project_id IS DISTINCT FROM OLD.project_id THEN
    IF TG_OP = 'INSERT' AND NEW.number IS NOT NULL THEN
      UPDATE public.task_projects SET issue_seq = GREATEST(issue_seq, NEW.number) WHERE id = NEW.project_id;
    ELSE
      UPDATE public.task_projects SET issue_seq = issue_seq + 1 WHERE id = NEW.project_id RETURNING issue_seq INTO NEW.number;
    END IF;
    IF NEW.rank IS NULL OR TG_OP = 'UPDATE' THEN
      SELECT COALESCE(max(rank), 0) + 1024 INTO NEW.rank FROM public.tasks WHERE project_id = NEW.project_id;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
  END IF;

  IF NEW.status_id IS NOT NULL THEN
    SELECT category, project_id = NEW.project_id INTO cur_cat, same FROM public.task_statuses WHERE id = NEW.status_id;
  END IF;
  IF NEW.status_id IS NOT NULL AND same AND (TG_OP = 'INSERT' OR NEW.status_id IS DISTINCT FROM OLD.status_id) THEN
    cat := cur_cat;
  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    legacy_led := true;
  ELSIF cur_cat IS NOT NULL THEN
    cat := cur_cat;
  ELSE
    legacy_led := true;
  END IF;
  IF legacy_led THEN
    cat := CASE NEW.status WHEN 'pending' THEN 'todo' WHEN 'in_progress' THEN 'in_progress' ELSE 'done' END;
  END IF;
  IF NEW.status_id IS NULL OR NOT COALESCE(same, false) OR cur_cat IS DISTINCT FROM cat THEN
    SELECT id INTO NEW.status_id FROM public.task_statuses WHERE project_id = NEW.project_id
     ORDER BY (category = cat) DESC, "position" LIMIT 1;
  END IF;

  IF cat = 'done' THEN
    IF legacy_led AND NEW.status = 'cancelled' THEN
      NEW.resolution := CASE WHEN NEW.resolution IN ('wont_do', 'duplicate') THEN NEW.resolution ELSE 'wont_do' END;
    ELSIF legacy_led THEN
      NEW.resolution := 'done';
    ELSE
      NEW.resolution := COALESCE(NEW.resolution, 'done');
    END IF;
    NEW.status := CASE WHEN NEW.resolution IN ('wont_do', 'duplicate') THEN 'cancelled' ELSE 'completed' END;
    IF TG_OP = 'INSERT' OR OLD.status NOT IN ('completed', 'cancelled') THEN
      NEW.completed_at := COALESCE(NEW.completed_at, now());
    END IF;
  ELSE
    NEW.status := CASE cat WHEN 'todo' THEN 'pending' ELSE 'in_progress' END;
    NEW.resolution := NULL;
    NEW.completed_at := NULL;
    NEW.completed_by := NULL;
  END IF;

  IF NEW.due_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.due_at IS DISTINCT FROM OLD.due_at) THEN
    -- The due day on the store's clock (India's for a store that names none).
    NEW.due_date := (NEW.due_at AT TIME ZONE public.store_tz())::date;
  ELSIF TG_OP = 'UPDATE' AND NEW.due_date IS DISTINCT FROM OLD.due_date AND NEW.due_at IS NOT DISTINCT FROM OLD.due_at THEN
    NEW.due_at := NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.due_date IS DISTINCT FROM OLD.due_date THEN
    NEW.due_notified_on := NULL;
  END IF;
  RETURN NEW;
END
$$;

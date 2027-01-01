-- admin-service: functions. Load order comes from infra/scripts/db-files.mjs.

-- Generated from live RDS jeffi_stores on 2026-06-30
-- Schema-only dump, no owner, no acl


--
-- Name: audit_label_for(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_label_for(col_name text, val_text text) RETURNS text
    LANGUAGE plpgsql STABLE
    AS $_$
DECLARE
  v_lookup_table TEXT;
  v_display_expr TEXT;
  v_result TEXT;
  v_uuid UUID;
BEGIN
  IF val_text IS NULL OR val_text = '' OR val_text = 'null' THEN
    RETURN NULL;
  END IF;

  BEGIN
    v_uuid := val_text::uuid;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;

  -- Admin actor columns: resolve display name via the linked users row
  -- (admins.username was removed; identity now lives on users).
  IF col_name IN ('admin_id', 'created_by', 'updated_by', 'completed_by', 'assigned_to') THEN
    BEGIN
      SELECT COALESCE(NULLIF(TRIM(u.first_name || ' ' || u.last_name), ''), u.email)
        INTO v_result
        FROM public.admins a JOIN public.users u ON u.id = a.user_id
       WHERE a.id = v_uuid LIMIT 1;
    EXCEPTION WHEN others THEN
      RETURN NULL;
    END;
    RETURN v_result;
  END IF;

  CASE
    WHEN col_name IN ('category_id', 'parent_category_id', 'parent_id') THEN
      v_lookup_table := 'categories'; v_display_expr := 'name';
    WHEN col_name = 'brand_id' THEN
      v_lookup_table := 'brands'; v_display_expr := 'name';
    WHEN col_name = 'product_id' THEN
      v_lookup_table := 'products'; v_display_expr := 'name';
    WHEN col_name = 'variant_id' THEN
      v_lookup_table := 'product_variants'; v_display_expr := 'variant_name';
    WHEN col_name = 'sub_variant_id' THEN
      v_lookup_table := 'product_sub_variants'; v_display_expr := 'sub_variant_name';
    WHEN col_name = 'supplier_id' THEN
      v_lookup_table := 'suppliers'; v_display_expr := 'name';
    WHEN col_name = 'coupon_id' THEN
      v_lookup_table := 'coupons'; v_display_expr := 'code';
    WHEN col_name = 'user_id' THEN
      v_lookup_table := 'users'; v_display_expr := 'email';
    ELSE
      RETURN NULL;
  END CASE;

  IF to_regclass(v_lookup_table) IS NULL THEN
    RETURN NULL;
  END IF;

  BEGIN
    EXECUTE format('SELECT %I::text FROM %I WHERE id = $1 LIMIT 1', v_display_expr, v_lookup_table)
      INTO v_result USING v_uuid;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;

  RETURN v_result;
END;
$_$;



--
-- Name: audit_row_change(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_row_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
DECLARE
  v_admin_id UUID;
  v_action TEXT;
  v_entity_id TEXT;
  v_diff JSONB := '{}'::jsonb;
  v_summary TEXT;
  v_old_json JSONB;
  v_new_json JSONB;
  k TEXT;
  v_name TEXT;
  v_old_val JSONB;
  v_new_val JSONB;
  v_old_text TEXT;
  v_new_text TEXT;
  v_from_label TEXT;
  v_to_label TEXT;
  v_field_obj JSONB;
  v_inflation_id TEXT;
  v_extra_meta JSONB;
  v_cols TEXT[];
  v_parent_col TEXT;
  v_parent TEXT;
  v_actor TEXT;
  v_row JSONB;
BEGIN
  BEGIN
    v_admin_id := NULLIF(current_setting('audit.admin_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_admin_id := NULL;
  END;

  v_inflation_id := NULLIF(current_setting('audit.inflation_id', true), '');
  v_actor := NULLIF(current_setting('audit.actor', true), '');

  IF NULLIF(current_setting('audit.skip', true), '') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Optional args: the only columns to diff (comma list), and the parent column(s) ('a|b' = first set)
  -- whose value goes in metadata.parent_id so the row shows on its parent's change log.
  IF TG_NARGS > 0 AND TG_ARGV[0] <> '' THEN v_cols := string_to_array(TG_ARGV[0], ','); END IF;
  IF TG_NARGS > 1 AND TG_ARGV[1] <> '' THEN v_parent_col := TG_ARGV[1]; END IF;

  IF TG_OP = 'INSERT' THEN
    v_action := 'create';
    v_new_json := to_jsonb(NEW);
    v_entity_id := COALESCE(v_new_json->>'id', v_new_json->>'kind', v_new_json->>'key', '');
  ELSIF TG_OP = 'UPDATE' THEN
    v_action := 'update';
    v_old_json := to_jsonb(OLD);
    v_new_json := to_jsonb(NEW);
    v_entity_id := COALESCE(v_new_json->>'id', v_new_json->>'kind', v_new_json->>'key', '');
    FOR k IN SELECT jsonb_object_keys(v_new_json) LOOP
      IF v_cols IS NOT NULL THEN
        IF NOT (k = ANY(v_cols)) THEN CONTINUE; END IF;
      ELSIF k IN ('updated_at', 'created_at') THEN CONTINUE;
      ELSIF k IN (
        'views_count', 'sales_count', 'search_vector',
        'ai_description', 'ai_use_cases', 'ai_enriched_at', 'ai_score',
        'last_viewed_at', 'last_login', 'last_purchased_at', 'last_computed_at',
        'embedding', 'embedding_text', 'content_hash',
        'inventory_quantity'
      ) THEN CONTINUE;
      ELSIF k LIKE 'last\_%' ESCAPE '\' THEN CONTINUE;
      ELSIF k LIKE '%\_count' ESCAPE '\' THEN CONTINUE;
      ELSIF k LIKE 'ai\_%' ESCAPE '\' THEN CONTINUE;
      END IF;
      v_old_val := v_old_json -> k;
      v_new_val := v_new_json -> k;
      IF v_old_val IS DISTINCT FROM v_new_val THEN
        v_old_text := v_old_json ->> k;
        v_new_text := v_new_json ->> k;
        v_from_label := audit_label_for(k, v_old_text);
        v_to_label   := audit_label_for(k, v_new_text);
        v_field_obj := jsonb_build_object('from', v_old_val, 'to', v_new_val);
        IF v_from_label IS NOT NULL THEN v_field_obj := v_field_obj || jsonb_build_object('fromLabel', v_from_label); END IF;
        IF v_to_label   IS NOT NULL THEN v_field_obj := v_field_obj || jsonb_build_object('toLabel',   v_to_label);   END IF;
        v_diff := v_diff || jsonb_build_object(k, v_field_obj);
      END IF;
    END LOOP;
    IF v_diff = '{}'::jsonb THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_action := 'delete';
    v_old_json := to_jsonb(OLD);
    v_entity_id := COALESCE(v_old_json->>'id', v_old_json->>'kind', v_old_json->>'key', '');
  END IF;

  v_name := COALESCE(
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'name',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'title',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_name',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'variant_name',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'sub_variant_name',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'sku',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'code',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'slug',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'file_name',
    left((CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'question', 80),
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'order_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'invoice_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'quote_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'rfq_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'sale_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'expense_number',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'email',
    (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'company_name',
    left((CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'description', 60),
    v_entity_id
  );

  IF TG_TABLE_NAME = 'product_images' THEN
    DECLARE
      v_pid TEXT;
      v_pname TEXT;
    BEGIN
      v_pid := (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_id';
      IF v_pid IS NOT NULL THEN
        EXECUTE 'SELECT name FROM products WHERE id = $1' INTO v_pname USING v_pid::uuid;
      END IF;
      v_summary := initcap(v_action) || ' image for "' || COALESCE(v_pname, 'unknown product') || '"';
    END;
  ELSIF TG_TABLE_NAME = 'variant_images' THEN
    DECLARE
      v_vid TEXT;
      v_pname TEXT;
      v_vname TEXT;
    BEGIN
      v_vid := (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'variant_id';
      IF v_vid IS NOT NULL THEN
        EXECUTE 'SELECT p.name, v.variant_name, p.id::text FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1'
          INTO v_pname, v_vname, v_parent USING v_vid::uuid;
      END IF;
      v_summary := initcap(v_action) || ' variant image for "' || COALESCE(v_pname, 'unknown product') ||
        '" / ' || COALESCE(v_vname, 'unknown variant');
    END;
  ELSIF TG_TABLE_NAME IN ('product_variants', 'product_sub_variants') THEN
    DECLARE
      v_pid TEXT;
      v_pname TEXT;
      v_label TEXT;
    BEGIN
      v_pid := (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_id';
      IF v_pid IS NOT NULL THEN
        EXECUTE 'SELECT name FROM products WHERE id = $1' INTO v_pname USING v_pid::uuid;
      END IF;
      v_label := CASE WHEN TG_TABLE_NAME = 'product_variants' THEN 'variant' ELSE 'sub-variant' END;
      v_summary := initcap(v_action) || ' ' || v_label || ' "' || v_name || '"' ||
        CASE WHEN v_pname IS NOT NULL THEN ' on "' || v_pname || '"' ELSE '' END;
    END;
  ELSE
    v_summary := initcap(v_action) || ' ' || TG_TABLE_NAME || ' "' || v_name || '"';
  END IF;

  v_extra_meta := CASE
    WHEN TG_TABLE_NAME = 'product_images' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'image_url', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'image_url',
        'thumbnail_url', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'thumbnail_url',
        'file_name', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'file_name',
        'product_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_id'
      )
    WHEN TG_TABLE_NAME = 'variant_images' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'image_url', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'image_url',
        'thumbnail_url', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'thumbnail_url',
        'file_name', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'file_name',
        'variant_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'variant_id'
      )
    WHEN TG_TABLE_NAME = 'product_media' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'image_url', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'url',
        'thumbnail_url', COALESCE((CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'thumbnail_url',
          CASE WHEN (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'kind' = 'image'
            THEN (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'url' END),
        'file_name', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'file_name',
        'variant_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'variant_id',
        'product_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'root_product_id'
      )
    WHEN TG_TABLE_NAME IN ('product_variants', 'product_sub_variants') THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'product_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_id'
      )
    WHEN TG_TABLE_NAME = 'purchase_order_items' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'po_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'po_id'
      )
    WHEN TG_TABLE_NAME = 'grn_items' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'grn_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'grn_id'
      )
    WHEN TG_TABLE_NAME = 'expense_payments' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'expense_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'expense_id'
      )
    WHEN TG_TABLE_NAME = 'shelf_stock' THEN
      jsonb_build_object(
        'op', TG_OP,
        'auto', true,
        'location_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'location_id',
        'product_id', (CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END)->>'product_id'
      )
    ELSE
      jsonb_build_object('op', TG_OP, 'auto', true)
  END;

  IF v_inflation_id IS NOT NULL THEN
    v_extra_meta := v_extra_meta || jsonb_build_object('inflation_id', v_inflation_id);
  END IF;

  IF v_parent_col IS NOT NULL THEN
    v_row := CASE TG_OP WHEN 'DELETE' THEN v_old_json ELSE v_new_json END;
    SELECT v_row->>c INTO v_parent FROM unnest(string_to_array(v_parent_col, '|')) c WHERE v_row->>c IS NOT NULL LIMIT 1;
  END IF;
  IF v_parent IS NOT NULL THEN
    v_extra_meta := v_extra_meta || jsonb_build_object('parent_id', v_parent);
  END IF;
  IF v_actor IS NOT NULL THEN
    v_extra_meta := v_extra_meta || jsonb_build_object('actor', v_actor);
  END IF;

  INSERT INTO admin_audit_log (admin_id, action, entity_type, entity_id, summary, diff, metadata)
  VALUES (
    v_admin_id,
    v_action,
    TG_TABLE_NAME,
    v_entity_id,
    v_summary,
    CASE WHEN v_diff = '{}'::jsonb THEN NULL ELSE v_diff END,
    v_extra_meta
  );

  RETURN COALESCE(NEW, OLD);
EXCEPTION WHEN others THEN
  RETURN COALESCE(NEW, OLD);
END;
$_$;



--
-- Name: cleanup_old_guest_users(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cleanup_old_guest_users(days_old integer DEFAULT 30) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  DELETE FROM users
  WHERE is_guest = TRUE
    AND created_at < NOW() - (days_old || ' days')::INTERVAL
    AND id NOT IN (SELECT DISTINCT user_id FROM cart_items)
    AND id NOT IN (SELECT DISTINCT user_id FROM wishlist_items);
END;
$$;



--
-- Name: merge_guest_cart_to_user(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.merge_guest_cart_to_user(p_guest_user_id uuid, p_actual_user_id uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO cart_items (user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, buy_unit, saved_for_later, saved_at, created_at, updated_at)
  SELECT
    p_actual_user_id,
    gc.product_id,
    gc.variant_id,
    gc.sub_variant_id,
    gc.quantity,
    gc.price_at_addition,
    gc.buy_mode,
    gc.buy_unit,
    gc.saved_for_later,
    gc.saved_at,
    gc.created_at,
    gc.updated_at
  FROM cart_items gc
  WHERE gc.user_id = p_guest_user_id
  -- Match the real arbiter index cart_items_upsert_key (COALESCE on variant/sub_variant + buy_mode),
  -- not a plain 4-column target that no unique index backs.
  ON CONFLICT (user_id, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid), buy_mode)
  DO UPDATE SET
    -- Digital products are capped at quantity 1 (a buyer owns a title once, not twice).
    quantity = CASE
      WHEN COALESCE((SELECT p.is_digital FROM products p WHERE p.id = EXCLUDED.product_id), false)
      THEN 1
      ELSE cart_items.quantity + EXCLUDED.quantity
    END,
    updated_at = NOW();

  DELETE FROM cart_items WHERE user_id = p_guest_user_id;

  INSERT INTO wishlist_items (user_id, product_id, created_at)
  SELECT
    p_actual_user_id,
    product_id,
    created_at
  FROM wishlist_items
  WHERE user_id = p_guest_user_id
  ON CONFLICT (user_id, product_id) DO NOTHING;

  DELETE FROM wishlist_items WHERE user_id = p_guest_user_id;

  UPDATE users
  SET
    merged_to_user_id = p_actual_user_id,
    updated_at = NOW()
  WHERE id = p_guest_user_id;
END;
$$;



--
-- Name: normalize_product_specifications(); Type: FUNCTION; Schema: public; Owner: -
-- Specifications are a key/value object or NULL: JSON null, arrays and scalars become NULL, so jsonb_each over them never throws.
--

CREATE FUNCTION public.normalize_product_specifications() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.specifications := NULL;
    RETURN NEW;
END;
$$;



--
-- Name: orders_search_vector_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.orders_search_vector_update() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('simple', coalesce(NEW.order_number, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW.invoice_number, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(NEW.customer_name, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(NEW.customer_email, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(NEW.customer_phone, '')), 'B');
  RETURN NEW;
END
$$;



--
-- Name: order_paid_day(); Type: FUNCTION; Schema: public; Owner: -
-- The day an order's money came in, for every place that marks one paid: now, or the time the writer gave. An invoice
-- typed as paid goes by its own day and a marketplace order as before (NULL); any other order made as paid was paid then,
-- a quotation turned into an order to deliver too. A refund keeps the day, one that failed sets no new one, and an order
-- that is no longer paid has none.
--

CREATE FUNCTION public.order_paid_day() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.payment_status IS NULL OR NEW.payment_status NOT IN ('paid', 'refunded') THEN
    NEW.paid_at := NULL;
    NEW.paid_via := NULL;
  ELSIF NEW.payment_status = 'paid' AND NEW.paid_at IS NULL AND NEW.status IS DISTINCT FROM 'draft' AND NEW.payment_mode <> 'marketplace' THEN
    IF TG_OP = 'INSERT' THEN
      IF (NEW.source <> 'offline' OR NEW.status = 'processing') AND NEW.invoice_date IS NULL THEN
        NEW.paid_at := COALESCE(NEW.created_at, now());
      END IF;
    ELSIF COALESCE(OLD.payment_status, '') NOT IN ('paid', 'refunded') AND OLD.status IS DISTINCT FROM 'draft' THEN
      NEW.paid_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$$;



--
-- Name: update_product_search_vector(); Type: FUNCTION; Schema: public; Owner: -
-- Brand, category and parent category names are indexed too, so "taparia spanner" finds the products.
--

CREATE FUNCTION public.update_product_search_vector() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_brand text;
    v_category text;
BEGIN
    SELECT b.name INTO v_brand FROM public.brands b WHERE b.id = NEW.brand_id;
    SELECT concat_ws(' ', c.name, pc.name) INTO v_category
      FROM public.categories c LEFT JOIN public.categories pc ON pc.id = c.parent_category_id
     WHERE c.id = NEW.category_id;
    NEW.search_vector :=
        setweight(to_tsvector('english', COALESCE(NEW.name, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(v_brand, '')), 'B') ||
        setweight(to_tsvector('english', COALESCE(NEW.description, '')), 'B') ||
        setweight(to_tsvector('english', COALESCE(v_category, '')), 'C') ||
        setweight(to_tsvector('english', COALESCE(NEW.short_description, '')), 'C') ||
        setweight(to_tsvector('english', COALESCE(NEW.sku, '')), 'C');
    RETURN NEW;
END;
$$;



--
-- Name: refresh_product_search_vectors(); Type: FUNCTION; Schema: public; Owner: -
-- A brand or category rename re-indexes its products (the BEFORE trigger recomputes on any UPDATE).
--

CREATE FUNCTION public.refresh_product_search_vectors() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_skip text := current_setting('audit.skip', true);
BEGIN
    PERFORM set_config('audit.skip', 'true', true);
    IF TG_TABLE_NAME = 'brands' THEN
        UPDATE public.products SET search_vector = NULL WHERE brand_id = NEW.id;
    ELSE
        UPDATE public.products SET search_vector = NULL
         WHERE category_id = NEW.id
            OR category_id IN (SELECT c.id FROM public.categories c WHERE c.parent_category_id = NEW.id);
    END IF;
    PERFORM set_config('audit.skip', COALESCE(v_skip, ''), true);
    RETURN NULL;
END;
$$;



--
-- Name: update_product_stock_status(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_product_stock_status() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.is_in_stock := NEW.stock_quantity > 0;
    RETURN NEW;
END;
$$;



--
-- Name: clear_off_with(); Type: FUNCTION; Schema: public; Owner: -
-- A product (or sub-category) switched by anything but its category's or brand's switch is no longer theirs to bring back.
--

CREATE FUNCTION public.clear_off_with() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.off_with := NULL;
    RETURN NEW;
END;
$$;



--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;



--
-- Name: validate_product_image_limit(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.validate_product_image_limit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    image_count INT;
BEGIN
    -- product_media mirrors (applyProductMediaTx) follow the Site Controls media limit instead.
    IF current_setting('product_media.mirror', true) = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(*) INTO image_count
    FROM product_images
    WHERE product_id = NEW.product_id;

    IF image_count >= 5 THEN
        RAISE EXCEPTION 'Cannot add more than 5 images per product';
    END IF;

    RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;


--
-- Name: record_product_prices(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.record_product_prices(p_product uuid) RETURNS void
    LANGUAGE plpgsql
    AS $$
-- Appends to product_price_history every selling price of the product that differs from the last one
-- recorded: each active variant and sub-variant, and the product itself (its lowest active price when it
-- has variants, as cards show it). The selling price is the stored one, which the cart charges; discount_pct
-- is only how it was worked out, and MRP less discount_pct can differ from it. 0 is no price: a draft has it
-- until somebody types one.
BEGIN
  INSERT INTO product_price_history (product_id, variant_id, sub_variant_id, price, price_ex_gst, mrp, recorded_at)
  WITH p AS (
    SELECT has_variants, base_price, price_ex_gst, mrp, 1 + COALESCE(gst_percentage, 0) / 100 AS g
    FROM products WHERE id = p_product
  ),
  raw AS (
    SELECT pv.id AS variant_id, NULL::uuid AS sub_variant_id, pv.price, pv.price_ex_gst, pv.mrp,
           NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = pv.id AND sv.is_active) AS leaf
    FROM product_variants pv
    WHERE pv.product_id = p_product AND pv.is_active AND pv.price IS NOT NULL
    UNION ALL
    SELECT sv.variant_id, sv.id, sv.price, sv.price_ex_gst, sv.mrp, true
    FROM product_sub_variants sv JOIN product_variants pv ON pv.id = sv.variant_id
    WHERE pv.product_id = p_product AND pv.is_active AND sv.is_active AND sv.price IS NOT NULL
  ),
  priced AS (
    SELECT r.variant_id, r.sub_variant_id, r.leaf, r.mrp, r.price,
           COALESCE(NULLIF(r.price_ex_gst, 0), round(r.price / p.g, 2)) AS price_ex_gst
    FROM raw r, p
  ),
  own AS (
    SELECT p.base_price AS price, COALESCE(NULLIF(p.price_ex_gst, 0), round(p.base_price / p.g, 2)) AS price_ex_gst,
           p.mrp, p.has_variants
    FROM p
  ),
  from_leaf AS (
    SELECT min(price) AS price, min(price_ex_gst) AS price_ex_gst, min(mrp) FILTER (WHERE mrp > 0) AS mrp FROM priced WHERE leaf AND price > 0
  ),
  cur AS (
    SELECT variant_id, sub_variant_id, price, price_ex_gst, mrp FROM priced
    UNION ALL
    SELECT NULL::uuid, NULL::uuid,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.price ELSE o.price END,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.price_ex_gst ELSE o.price_ex_gst END,
           CASE WHEN o.has_variants AND f.price IS NOT NULL THEN f.mrp ELSE o.mrp END
    FROM own o, from_leaf f
  ),
  last AS (
    SELECT DISTINCT ON (variant_id, sub_variant_id) variant_id, sub_variant_id, price, price_ex_gst
    FROM product_price_history WHERE product_id = p_product AND price > 0
    ORDER BY variant_id, sub_variant_id, recorded_at DESC
  )
  SELECT p_product, c.variant_id, c.sub_variant_id, c.price, c.price_ex_gst, c.mrp, clock_timestamp()
  FROM cur c
  LEFT JOIN last l ON l.variant_id IS NOT DISTINCT FROM c.variant_id AND l.sub_variant_id IS NOT DISTINCT FROM c.sub_variant_id
  WHERE c.price > 0 AND (l.price IS NULL OR l.price <> c.price OR l.price_ex_gst IS DISTINCT FROM c.price_ex_gst);
END
$$;


--
-- Name: track_product_prices(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.track_product_prices() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
-- Statement-level, so a save that rewrites hundreds of sub-variants records each product once.
-- Updates count only when a price input changed; stock and other edits are skipped.
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'products' THEN
    PERFORM public.record_product_prices(n.id) FROM new_rows n JOIN old_rows o ON o.id = n.id
    WHERE (n.base_price, n.price_ex_gst, n.mrp, n.mrp_ex_gst, n.discount_pct, n.gst_percentage, n.has_variants)
          IS DISTINCT FROM (o.base_price, o.price_ex_gst, o.mrp, o.mrp_ex_gst, o.discount_pct, o.gst_percentage, o.has_variants);
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.record_product_prices(s.product_id) FROM (
      SELECT DISTINCT n.product_id FROM new_rows n JOIN old_rows o ON o.id = n.id
      WHERE (n.price, n.price_ex_gst, n.mrp, n.mrp_ex_gst, n.is_active, n.product_id)
            IS DISTINCT FROM (o.price, o.price_ex_gst, o.mrp, o.mrp_ex_gst, o.is_active, o.product_id)
    ) s;
  ELSIF TG_OP = 'INSERT' AND TG_TABLE_NAME = 'products' THEN
    PERFORM public.record_product_prices(n.id) FROM new_rows n;
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.record_product_prices(s.product_id) FROM (SELECT DISTINCT product_id FROM new_rows) s;
  ELSE
    PERFORM public.record_product_prices(s.product_id) FROM (SELECT DISTINCT product_id FROM old_rows) s;
  END IF;
  RETURN NULL;
END
$$;


--
-- Name: product_prior_price(uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.product_prior_price(p_product uuid, p_variant uuid DEFAULT NULL, p_sub uuid DEFAULT NULL) RETURNS jsonb
    LANGUAGE sql STABLE
    AS $$
-- "Prior price" of rule 4(13): the lowest price in the 30 days before the current reduction took effect,
-- or before now when the last change was not a reduction. {price, priceExGst, since}; since is set when
-- the history starts inside that window (the lowest price since then), null when the 30 days are covered.
-- Rows of 0 are drafts from before 26 December 2026, not prices.
  WITH h AS (
    SELECT price, price_ex_gst, recorded_at FROM public.product_price_history
    WHERE product_id = p_product AND variant_id IS NOT DISTINCT FROM p_variant AND sub_variant_id IS NOT DISTINCT FROM p_sub
      AND price > 0
  ),
  cur AS (SELECT price, recorded_at FROM h ORDER BY recorded_at DESC LIMIT 1),
  prev AS (SELECT h.price FROM h, cur WHERE h.recorded_at < cur.recorded_at ORDER BY h.recorded_at DESC LIMIT 1),
  a AS (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM cur, prev WHERE cur.price < prev.price) THEN (SELECT recorded_at FROM cur) ELSE now() END AS at
  ),
  win AS (
    SELECT h.price, h.price_ex_gst FROM h, a WHERE h.recorded_at < a.at AND h.recorded_at > a.at - interval '30 days'
    UNION ALL
    (SELECT h.price, h.price_ex_gst FROM h, a WHERE h.recorded_at <= a.at - interval '30 days' ORDER BY h.recorded_at DESC LIMIT 1)
  )
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE jsonb_build_object(
    'price', min(win.price)::float8,
    'priceExGst', min(win.price_ex_gst)::float8,
    'since', (SELECT CASE WHEN min(h.recorded_at) > (SELECT at FROM a) - interval '30 days' THEN min(h.recorded_at) END FROM h)
  ) END
  FROM win
$$;


--
-- Name: task_seed_statuses(uuid); Type: FUNCTION; Schema: public; Owner: -
-- The built-in workflow for a project that has none: To do, In progress, In review, Done.
--

CREATE FUNCTION public.task_seed_statuses(p_project uuid) RETURNS void
    LANGUAGE sql
    AS $$
  INSERT INTO public.task_statuses (project_id, key, category, "position")
  SELECT p_project, s.key, s.category, s.pos
    FROM (VALUES ('todo', 'todo', 0), ('in_progress', 'in_progress', 1), ('review', 'in_progress', 2), ('done', 'done', 3)) AS s(key, category, pos)
   WHERE NOT EXISTS (SELECT 1 FROM public.task_statuses WHERE project_id = p_project)
$$;


--
-- Name: task_default_project(); Type: FUNCTION; Schema: public; Owner: -
-- The store's default project, made (OPS, built-in workflow) the first time anything needs it.
--

CREATE FUNCTION public.task_default_project() RETURNS uuid
    LANGUAGE plpgsql
    AS $$
DECLARE
  pid uuid;
BEGIN
  SELECT id INTO pid FROM public.task_projects WHERE is_default LIMIT 1;
  IF pid IS NOT NULL THEN
    RETURN pid;
  END IF;
  UPDATE public.task_projects SET is_default = true
   WHERE id = (SELECT id FROM public.task_projects WHERE archived_at IS NULL ORDER BY created_at LIMIT 1)
  RETURNING id INTO pid;
  IF pid IS NULL THEN
    INSERT INTO public.task_projects (key, is_default) VALUES ('OPS', true) ON CONFLICT DO NOTHING RETURNING id INTO pid;
    IF pid IS NULL THEN
      SELECT id INTO pid FROM public.task_projects WHERE is_default LIMIT 1;
    END IF;
  END IF;
  PERFORM public.task_seed_statuses(pid);
  RETURN pid;
END
$$;


--
-- Name: tasks_before_write(); Type: FUNCTION; Schema: public; Owner: -
-- Fills project, number and rank, and keeps the legacy status (pending | in_progress | completed | cancelled) and the
-- workflow status_id in step whichever one the writer changed, so code that only knows the legacy values keeps working.
-- A status_id from another project (a move) is mapped by category. due_at sets due_date (IST); a new date clears due_at.
--

CREATE FUNCTION public.tasks_before_write() RETURNS trigger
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


--
-- Name: store_country(); Type: FUNCTION; Schema: public; Owner: -
-- The store's region from the site_settings keys lib/region reads: ISO 3166 country here, ISO 4217 currency and
-- IANA zone below. Unset or malformed reads India. Each call reads the table, so a per-row caller writes
-- (SELECT public.store_tz()) to run it once per query.
--

CREATE FUNCTION public.store_country() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
    (SELECT upper(btrim(value)) FROM public.site_settings
     WHERE key = 'store_country' AND upper(btrim(value)) ~ '^[A-Z]{2}$' LIMIT 1),
    'IN')
$$;


--
-- Name: store_currency(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.store_currency() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
    (SELECT upper(btrim(value)) FROM public.site_settings
     WHERE key = 'store_currency' AND upper(btrim(value)) ~ '^[A-Z]{3}$' LIMIT 1),
    'INR')
$$;


--
-- Name: store_tz(); Type: FUNCTION; Schema: public; Owner: -
-- Well formed is not enough here: AT TIME ZONE raises on a zone this server's tzdata lacks, so that falls back too.
--

CREATE FUNCTION public.store_tz() RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  tz text;
BEGIN
  SELECT btrim(value) INTO tz FROM public.site_settings WHERE key = 'store_time_zone' LIMIT 1;
  IF tz IS NULL OR tz !~ '^[A-Za-z][A-Za-z0-9_+/-]*$' THEN
    RETURN 'Asia/Kolkata';
  END IF;
  PERFORM now() AT TIME ZONE tz;
  RETURN tz;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN 'Asia/Kolkata';
END
$$;


--
-- Name: price_as_entered(); Type: FUNCTION; Schema: public; Owner: -
-- Outside India a price is charged as entered: the ex-GST copies take the entered prices and the tax rate is 0, so a
-- reader that takes the ex-GST price with GST off (pickUnitPrice, addonChargedPrice) charges what the owner typed.
-- Its triggers fire only WHEN (public.store_country() <> 'IN'), so an Indian store is never touched.
--

CREATE FUNCTION public.price_as_entered() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_TABLE_NAME = 'products' THEN
    NEW.gst_percentage := 0;
    NEW.price_ex_gst := NEW.base_price;
    NEW.mrp_ex_gst := NEW.mrp;
    NEW.subscription_price_ex_gst := NEW.subscription_price;
  ELSIF TG_TABLE_NAME = 'product_addons' THEN
    NEW.gst_rate := 0;
  ELSE
    -- product_variants, product_sub_variants
    NEW.price_ex_gst := NEW.price;
    NEW.mrp_ex_gst := NEW.mrp;
  END IF;
  RETURN NEW;
END
$$;


--
-- Name: reprice_as_entered(); Type: FUNCTION; Schema: public; Owner: -
-- Re-saves the rows price_as_entered() would change, for a store that has just left India (set-store-region runs it in
-- the same transaction). Does nothing in an Indian store or on rows already as entered.
--

CREATE FUNCTION public.reprice_as_entered() RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF public.store_country() = 'IN' THEN
    RETURN;
  END IF;
  UPDATE public.products SET base_price = base_price
   WHERE gst_percentage IS DISTINCT FROM 0 OR price_ex_gst IS DISTINCT FROM base_price
      OR mrp_ex_gst IS DISTINCT FROM mrp OR subscription_price_ex_gst IS DISTINCT FROM subscription_price;
  UPDATE public.product_variants SET price = price
   WHERE price_ex_gst IS DISTINCT FROM price OR mrp_ex_gst IS DISTINCT FROM mrp;
  UPDATE public.product_sub_variants SET price = price
   WHERE price_ex_gst IS DISTINCT FROM price OR mrp_ex_gst IS DISTINCT FROM mrp;
  UPDATE public.product_addons SET gst_rate = gst_rate WHERE gst_rate IS DISTINCT FROM 0;
END
$$;


--
-- Name: current_prices(uuid[]); Type: FUNCTION; Schema: public; Owner: -
-- Every price the products have now, one row each (kinds: tables/price-versions.sql). 0 is no price.
--

CREATE FUNCTION public.current_prices(p_products uuid[]) RETURNS TABLE(product_id uuid, variant_id uuid, sub_variant_id uuid, kind text, scope text, scope_name text, value numeric, ex_tax numeric, currency character varying)
    LANGUAGE sql STABLE
    AS $$
  WITH p AS (
    SELECT t.*, 1 + COALESCE(t.gst_percentage, 0) / 100.0 AS g FROM public.products t WHERE t.id = ANY (p_products)
  ),
  item AS (
    -- A product with variants sells by its variants: its own selling price is only what cards show as "from".
    SELECT p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id, p.g,
           CASE WHEN NOT p.has_variants THEN p.base_price END AS price, CASE WHEN NOT p.has_variants THEN p.price_ex_gst END AS price_ex,
           CASE WHEN NOT p.has_variants THEN p.mrp END AS mrp, CASE WHEN NOT p.has_variants THEN p.mrp_ex_gst END AS mrp_ex,
           CASE WHEN NOT p.has_variants THEN p.discount_pct END AS discount, p.cost_price AS cost, p.subscription_price AS sub_price, p.subscription_prices AS sub_prices
      FROM p
    UNION ALL
    SELECT p.id, v.id, NULL, p.g, v.price, v.price_ex_gst, v.mrp, v.mrp_ex_gst, v.discount_pct, v.cost_price, v.subscription_price, v.subscription_prices
      FROM p JOIN public.product_variants v ON v.product_id = p.id
    UNION ALL
    SELECT p.id, v.id, s.id, p.g, s.price, s.price_ex_gst, s.mrp, s.mrp_ex_gst, s.discount_pct, NULL, s.subscription_price, s.subscription_prices
      FROM p JOIN public.product_variants v ON v.product_id = p.id JOIN public.product_sub_variants s ON s.variant_id = v.id
  ),
  bought AS (
    SELECT DISTINCT ON (ps.product_id, ps.variant_id, ps.sub_variant_id, ps.supplier_id)
           ps.product_id, COALESCE(ps.variant_id, s.variant_id) AS variant_id, ps.sub_variant_id, ps.supplier_id, su.name, ps.list_price, ps.discount_pct, ps.currency,
           CASE WHEN ps.list_price > 0 AND round(ps.list_price * (1 - COALESCE(ps.discount_pct, 0) / 100.0), 2) = ps.unit_cost
                THEN round(ps.list_price * (1 - COALESCE(ps.discount_pct, 0) / 100.0), 4)
                ELSE round(ps.unit_cost / CASE WHEN ps.gst_inclusive THEN p.g ELSE 1 END, 4) END AS cost
      FROM p JOIN public.product_suppliers ps ON ps.product_id = p.id
      LEFT JOIN public.product_sub_variants s ON s.id = ps.sub_variant_id
      LEFT JOIN public.suppliers su ON su.id = ps.supplier_id
     WHERE ps.is_active
     ORDER BY ps.product_id, ps.variant_id, ps.sub_variant_id, ps.supplier_id, ps.effective_date DESC, ps.created_at DESC
  ),
  prices AS (
    SELECT i.product_id, i.variant_id, i.sub_variant_id, k.kind, ''::text AS scope, NULL::text AS scope_name, k.value, k.ex_tax, NULL::varchar AS currency
      FROM item i CROSS JOIN LATERAL (VALUES
        ('selling', i.price, COALESCE(NULLIF(i.price_ex, 0), i.price / i.g)),
        ('mrp', i.mrp, COALESCE(NULLIF(i.mrp_ex, 0), i.mrp / i.g)),
        ('discount', i.discount, NULL),
        ('cost', i.cost, i.cost),
        ('subscription', i.sub_price, i.sub_price / i.g)) AS k(kind, value, ex_tax)
    UNION ALL
    SELECT i.product_id, i.variant_id, i.sub_variant_id, 'subscription', e.key, e.key, (e.value)::numeric, (e.value)::numeric / i.g, NULL
      FROM item i CROSS JOIN LATERAL jsonb_each_text(CASE WHEN jsonb_typeof(i.sub_prices) = 'object' THEN i.sub_prices ELSE '{}'::jsonb END) e
     WHERE e.value ~ '^[0-9]+(\.[0-9]+)?$'
    UNION ALL
    SELECT b.product_id, b.variant_id, b.sub_variant_id, k.kind, b.supplier_id::text, b.name, k.value, k.ex_tax, b.currency
      FROM bought b CROSS JOIN LATERAL (VALUES
        ('supplier_list', b.list_price, b.list_price),
        ('supplier_discount', CASE WHEN b.list_price > 0 THEN b.discount_pct END, NULL),
        ('supplier_cost', b.cost, b.cost)) AS k(kind, value, ex_tax)
    UNION ALL
    SELECT DISTINCT ON (u.product_id, u.variant_id, u.sub_variant_id, lower(u.unit), u.factor)
           u.product_id, COALESCE(u.variant_id, s.variant_id), u.sub_variant_id, 'unit', lower(u.unit) || ':' || trim_scale(u.factor), COALESCE(NULLIF(u.display_label, ''), u.unit), u.price_override, u.price_override / p.g, NULL
      FROM p JOIN public.product_units u ON u.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = u.sub_variant_id
    UNION ALL
    SELECT a.product_id, NULL, NULL, 'service', a.id::text, a.name, a.price, a.price / (1 + COALESCE(CASE WHEN a.gst_from_product THEN p.gst_percentage ELSE a.gst_rate END, 0) / 100.0), NULL
      FROM p JOIN public.product_addons a ON a.product_id = p.id
    UNION ALL
    SELECT a.product_id, COALESCE(t.variant_id, s.variant_id), t.sub_variant_id, 'service', a.id::text, a.name, t.price, t.price / (1 + COALESCE(CASE WHEN a.gst_from_product THEN p.gst_percentage ELSE a.gst_rate END, 0) / 100.0), NULL
      FROM p JOIN public.product_addons a ON a.product_id = p.id JOIN public.product_addon_targets t ON t.addon_id = a.id LEFT JOIN public.product_sub_variants s ON s.id = t.sub_variant_id
     WHERE COALESCE(t.variant_id, t.sub_variant_id) IS NOT NULL
    UNION ALL
    SELECT DISTINCT ON (l.product_id, l.variant_id, l.sub_variant_id, l.channel)
           l.product_id, COALESCE(l.variant_id, s.variant_id), l.sub_variant_id, 'channel', l.channel::text, l.channel::text, l.listed_price, l.listed_price / p.g, NULL
      FROM p JOIN public.marketplace_listings l ON l.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = l.sub_variant_id
    UNION ALL
    SELECT DISTINCT ON (o.product_id, o.variant_id, o.sub_variant_id, o.site)
           o.product_id, COALESCE(o.variant_id, s.variant_id), o.sub_variant_id, 'channel', 'ebay:' || o.site, 'eBay ' || o.site, o.typed_price, NULL, o.currency
      FROM p JOIN public.ebay_offers o ON o.product_id = p.id LEFT JOIN public.product_sub_variants s ON s.id = o.sub_variant_id
  )
  SELECT c.product_id, c.variant_id, c.sub_variant_id, c.kind, c.scope, c.scope_name, NULLIF(round(c.value, 4), 0), CASE WHEN c.value <> 0 THEN round(c.ex_tax, 4) END, c.currency FROM prices c
$$;


--
-- Name: record_price_versions(uuid[]); Type: FUNCTION; Schema: public; Owner: -
-- Appends each price of the products that differs from the last version recorded.
--

CREATE FUNCTION public.record_price_versions(p_products uuid[]) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_admin uuid;
BEGIN
  BEGIN
    v_admin := NULLIF(current_setting('audit.admin_id', true), '')::uuid;
  EXCEPTION WHEN others THEN
    v_admin := NULL;
  END;
  INSERT INTO public.price_versions (product_id, variant_id, sub_variant_id, kind, scope, scope_name, value, ex_tax, currency, admin_id, actor)
  WITH today AS (
    SELECT c.*, COALESCE(c.sub_variant_id, c.variant_id, c.product_id) AS item FROM public.current_prices(p_products) c
  ),
  last AS (
    SELECT DISTINCT ON (i.item, l.kind, l.scope) l.*, i.item
      FROM public.price_versions l CROSS JOIN LATERAL (SELECT COALESCE(l.sub_variant_id, l.variant_id, l.product_id) AS item) i
     WHERE l.product_id = ANY (p_products)
     ORDER BY i.item, l.kind, l.scope, l.recorded_at DESC
  ),
  changed AS (
    SELECT t.product_id, t.variant_id, t.sub_variant_id, t.kind, t.scope, t.scope_name, t.value, t.ex_tax, t.currency
      FROM today t LEFT JOIN last l ON l.item = t.item AND l.kind = t.kind AND l.scope = t.scope
     WHERE t.value IS DISTINCT FROM l.value
    UNION ALL
    -- The supplier, unit, service or channel is gone: its price ends. Items deleted in this statement take their versions along.
    SELECT l.product_id, l.variant_id, l.sub_variant_id, l.kind, l.scope, l.scope_name, NULL, NULL, l.currency
      FROM last l
     WHERE l.value IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM today t WHERE t.item = l.item AND t.kind = l.kind AND t.scope = l.scope)
       AND EXISTS (SELECT 1 FROM public.products p WHERE p.id = l.product_id)
       AND (l.variant_id IS NULL OR EXISTS (SELECT 1 FROM public.product_variants v WHERE v.id = l.variant_id))
       AND (l.sub_variant_id IS NULL OR EXISTS (SELECT 1 FROM public.product_sub_variants s WHERE s.id = l.sub_variant_id))
  )
  SELECT c.product_id, c.variant_id, c.sub_variant_id, c.kind, c.scope, c.scope_name, c.value, c.ex_tax, c.currency, v_admin, NULLIF(current_setting('audit.actor', true), '')
    FROM changed c;
END
$$;


--
-- Name: track_price_versions(); Type: FUNCTION; Schema: public; Owner: -
-- Statement-level, so a save that rewrites hundreds of sub-variants reads each product once. TG_ARGV: the price columns; an
-- update that changes none of them (stock, views) is skipped.
--

CREATE FUNCTION public.track_price_versions() RETURNS trigger
    LANGUAGE plpgsql
    AS $_$
DECLARE
  v_ids uuid[];
  v_id text := CASE TG_TABLE_NAME WHEN 'products' THEN 'n.id' WHEN 'product_addon_targets' THEN '(SELECT a.product_id FROM public.product_addons a WHERE a.id = n.addon_id)' ELSE 'n.product_id' END;
  v_cols text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM new_rows n', v_id) INTO v_ids;
  ELSIF TG_OP = 'DELETE' THEN
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM old_rows n', v_id) INTO v_ids;
  ELSE
    SELECT string_agg(format('n.%1$I IS DISTINCT FROM o.%1$I', c), ' OR ') INTO v_cols FROM unnest(string_to_array(TG_ARGV[0], ',')) c;
    EXECUTE format('SELECT array_agg(DISTINCT %s) FROM new_rows n JOIN old_rows o ON o.id = n.id WHERE %s', v_id, v_cols) INTO v_ids;
  END IF;
  v_ids := array_remove(v_ids, NULL);
  IF cardinality(v_ids) > 0 THEN PERFORM public.record_price_versions(v_ids); END IF;
  RETURN NULL;
END
$_$;

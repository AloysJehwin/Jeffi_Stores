-- Specifications stored as JSON null (spreadsheet imports before the publish fix) crashed category pages.
-- They become SQL NULL; new writes are kept to an object or NULL by normalize_products_specifications.
UPDATE public.products
   SET specifications = NULL
 WHERE specifications IS NOT NULL
   AND jsonb_typeof(specifications) <> 'object';

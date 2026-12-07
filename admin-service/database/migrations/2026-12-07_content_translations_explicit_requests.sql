-- Translations now run only when someone asks (content_translations.engine says which engine). Rows queued by the old
-- automatic run are dropped when nothing was ever translated, and marked out of date when there is an older text.
-- Safe to run twice.
DELETE FROM content_translations
 WHERE status = 'pending' AND engine IS NULL AND origin = 'machine' AND COALESCE(text, '') = '';

UPDATE content_translations
   SET status = 'stale', locked_until = NULL, last_error = NULL, attempts = 0, updated_at = now()
 WHERE status = 'pending' AND engine IS NULL AND origin = 'machine';

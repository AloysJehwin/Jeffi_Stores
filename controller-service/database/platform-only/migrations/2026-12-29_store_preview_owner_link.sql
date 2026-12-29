-- Who took a store preview: the release's schema diff creates the table, not its foreign key.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'store_previews_taken_by_fkey' AND conrelid = 'public.store_previews'::regclass) THEN
    ALTER TABLE ONLY public.store_previews ADD CONSTRAINT store_previews_taken_by_fkey
      FOREIGN KEY (taken_by) REFERENCES public.owners(id) ON DELETE SET NULL;
  END IF;
END $$;

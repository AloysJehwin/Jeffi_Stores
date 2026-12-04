// The latest Google copy of a file, for "Open in Google", and whether its content came from Google (imported or
// folder-synced). Its own module: the file queries build their SQL from it at load time.
export const googleUrlSql = (alias: string) =>
  `(SELECT g.web_view_link FROM drive_google_links g WHERE g.file_id = ${alias}.id ORDER BY g.synced_at DESC LIMIT 1) AS google_url,
   (${alias}.source = 'google_drive' OR EXISTS (SELECT 1 FROM drive_google_links s WHERE s.file_id = ${alias}.id AND s.sync_folder_id IS NOT NULL)) AS from_google`

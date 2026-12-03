// The latest Google copy of a file, for "Open in Google". Its own module: the file queries build their
// SQL from it at load time.
export const googleUrlSql = (alias: string) =>
  `(SELECT g.web_view_link FROM drive_google_links g WHERE g.file_id = ${alias}.id ORDER BY g.synced_at DESC LIMIT 1) AS google_url`

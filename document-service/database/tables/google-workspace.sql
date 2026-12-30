-- document-service: tables. Load order comes from infra/scripts/db-files.mjs.

--
-- Google Workspace: which of our files, folders, text fields and list exports have a copy in the
-- store's own Google account. Rows are written only when an admin clicks something.
--


--
-- Name: drive_google_links; Type: TABLE; Schema: public; Owner: -
-- One drive file <-> one Google Drive file (imported, saved or synced). file_id goes NULL when our
-- file is purged; sync_folder_id is the folder whose "Sync now" paired the two.
--

CREATE TABLE public.drive_google_links (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    file_id uuid,
    sync_folder_id uuid,
    google_file_id character varying(128) NOT NULL,
    google_parent_id character varying(128),
    web_view_link text,
    google_mime character varying(120),
    google_modified_at timestamp with time zone,
    content_sha character varying(64),
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: drive_google_folders; Type: TABLE; Schema: public; Owner: -
-- A drive folder linked to a Google Drive folder. synced_under is the user-linked top folder for
-- subfolders that sync created or paired, NULL on the top folder itself.
--

CREATE TABLE public.drive_google_folders (
    folder_id uuid NOT NULL,
    synced_under uuid,
    google_folder_id character varying(128) NOT NULL,
    google_folder_name character varying(255) NOT NULL,
    web_view_link text,
    linked_by_admin_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_synced_at timestamp with time zone
);


--
-- Name: google_doc_links; Type: TABLE; Schema: public; Owner: -
-- The Google Doc behind one long-text field (link_key: product:<id>:description, ...).
--

CREATE TABLE public.google_doc_links (
    link_key character varying(160) NOT NULL,
    doc_id character varying(128) NOT NULL,
    title character varying(255) NOT NULL,
    created_by_admin_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: google_sheet_exports; Type: TABLE; Schema: public; Owner: -
-- The Google Sheet a list export was written to, so "Refresh sheet" rewrites the same one.
--

CREATE TABLE public.google_sheet_exports (
    export_key character varying(64) NOT NULL,
    spreadsheet_id character varying(128) NOT NULL,
    title character varying(255) NOT NULL,
    row_count integer DEFAULT 0 NOT NULL,
    refreshed_by_admin_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    refreshed_at timestamp with time zone DEFAULT now() NOT NULL
);

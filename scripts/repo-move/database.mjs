// The root database/ folder goes to the folders that own it (layout.mjs): extensions.sql to admin-service, whose SQL
// uses all four extensions, and its README to infra/docs/DATABASE.md. Every other folder whose SQL needs an extension
// gets an extensions.sql of its own, cut from that file; the manifest loads every folder's before any table. The
// union is the same four extensions in every set, so no database changes.
export const EXTENSIONS_HOME = 'admin-service/database/extensions.sql'

// What each folder's SQL uses: gin_trgm_ops (pg_trgm), uuid_generate_v4 (uuid-ossp). vector is admin's alone, and
// unaccent is store-core's tax SQL over admin's tables.
export const EXTENSIONS_FOR = {
  'business-service/database/extensions.sql': ['uuid-ossp'],
  'controller-service/database/extensions.sql': ['uuid-ossp'],
  'document-service/database/extensions.sql': ['pg_trgm', 'uuid-ossp'],
  'messaging-service/database/extensions.sql': ['uuid-ossp'],
  'showcase-service/database/platform-only/extensions.sql': ['uuid-ossp'],
  'storefront-service/database/extensions.sql': ['pg_trgm', 'uuid-ossp'],
}

// One folder's file: the named extensions' blocks, as the home file has them.
export function extensionFile(home, names) {
  const blocks = new Map()
  for (const part of home.split(/\n(?=--\n-- Name: )/)) {
    const name = /^--\n-- Name: ([^;]+); Type: EXTENSION;/.exec(part)?.[1]
    if (name) blocks.set(name, part.trimEnd())
  }
  const missing = names.filter(n => !blocks.has(n))
  if (missing.length) throw new Error(`${EXTENSIONS_HOME} has no ${missing.join(', ')}`)
  const head = [
    `-- The extensions this folder's SQL needs, as ${EXTENSIONS_HOME} has them.`,
    '-- Every folder\'s extensions.sql loads before any table (infra/scripts/db-files.mjs); IF NOT EXISTS makes repeats harmless.',
  ]
  return `${head.join('\n')}\n\n\n${names.map(n => blocks.get(n)).join('\n\n\n')}\n`
}

// The files to write (path → text) where the folder exists and the file does not yet.
export function extensionFiles(exists, read) {
  if (!exists(EXTENSIONS_HOME)) return {}
  const home = read(EXTENSIONS_HOME)
  const out = {}
  for (const [file, names] of Object.entries(EXTENSIONS_FOR)) {
    if (exists(file.slice(0, file.lastIndexOf('/'))) && !exists(file)) out[file] = extensionFile(home, names)
  }
  return out
}

// For the check: a folder that exists without its file.
export const missingExtensionFiles = exists =>
  Object.keys(EXTENSIONS_FOR).filter(f => exists(f.slice(0, f.lastIndexOf('/'))) && !exists(f)).map(file => ({ file, find: 'its extensions.sql (run rewrite)' }))

const MANIFEST = ['infra/scripts/db-files.mjs', 'controller-service/src/lib/db-files.ts']
const UPGRADE = 'infra/deploy/k8s/db/upgrade-check.sh'

// Every replacement holds only names of the new layout, so the rewrite that follows leaves it as it is.
export const DB_PATCHES = [
  // The manifest: owners are the services and packages, and each set starts with its folders' extensions.sql.
  { file: MANIFEST[0], find: 'every `database/` folder (repo root, each service, each package)', replace: 'every `database/` folder (each service, each package)' },
  { file: MANIFEST[1], find: 'every database/ folder (repo root, each service, each package)', replace: 'every database/ folder (each service, each package)' },
  ...MANIFEST.flatMap(file => [
    { file, find: 'Owner folders that have a database/: the repo root first, then services and packages by name.', replace: 'Owner folders that have a database/: services, then packages, by name.' },
    {
      file,
      find: "  return [root, ...subdirs(root), ...subdirs(path.join(root, 'packages'))]",
      replace: "  return [...subdirs(root), ...subdirs(path.join(root, 'infra', 'shared'))]",
    },
    {
      file,
      find: "  const out = set === 'control-plane' ? [] : [path.join(root, 'database', 'extensions.sql')].filter(f => fs.existsSync(f))",
      replace: "  // Each folder's extensions.sql first: what its tables need (IF NOT EXISTS, so a repeat is harmless).\n  const out = set === 'control-plane' ? [] : dirs.map(d => path.join(d, 'extensions.sql')).filter(f => fs.existsSync(f))",
    },
  ]),
  { file: MANIFEST[1], find: '/** extensions.sql, every tables/*.sql,', replace: "/** Each folder's extensions.sql, every tables/*.sql," },
  // The repo root, found from an app's folder in an image: infra/shared is there too (assets, the secrets loader).
  {
    file: 'infra/shared/store-core/src/lib/shared/paths.ts',
    find: "// with database/, the services' database/ folders, certs/ and packages/ one level up.",
    replace: "// with the services' database/ folders, certs/ and infra/shared/ one level up.",
  },
  {
    file: 'infra/shared/store-core/src/lib/shared/paths.ts',
    find: "// The root is the folder with database/extensions.sql: each service has a database/ of its own, the root's alone has that file.\nconst ROOT_MARKER = path.join('database', 'extensions.sql')",
    replace: "// The root is the folder with infra/shared, in an image too (the assets, the secrets loader); no service folder has one.\nconst ROOT_MARKER = path.join('infra', 'shared')",
  },
  { file: 'infra/shared/store-core/src/lib/shared/paths.ts', find: '/** A path at the repo root (database/, <service>/database/,', replace: '/** A path at the repo root (<service>/database/,' },
  // The upgrade check loads the live commit's schema with that commit's own loader, so it reads either layout.
  {
    file: UPGRADE,
    find: `git archive "$BASE" $(git ls-tree -r --name-only "$BASE" | grep -E '(^|/)database/|^scripts/db-files\\.mjs$') | tar -x -C "$W/live"\n`,
    replace: `git archive "$BASE" $(git ls-tree -r --name-only "$BASE" | grep -E '(^|/)database/|(^|/)db-files\\.mjs$') | tar -x -C "$W/live"\nTOOL=$(cd "$W/live" && find . -name db-files.mjs -not -path '*/node_modules/*' | head -1) # where that version keeps it\n`,
  },
  {
    file: UPGRADE,
    find: '  run "$(url "$db" postgres)" -f "$W/live/database/extensions.sql"\n',
    replace: `  (cd "$W/live" && node "$TOOL" platform | grep 'extensions\\.sql$' | xargs cat) | run "$(url "$db" postgres)"\n`,
  },
  { file: UPGRADE, find: '(cd "$W/live" && node scripts/db-files.mjs ', replace: '(cd "$W/live" && node "$TOOL" ', count: 2 },
  // The conventions check: no root database/ at all, and extensions.sql is a place the manifest loads from.
  {
    file: 'infra/scripts/check-conventions.mjs',
    find: `    if (f.startsWith('database/') && !['database/README.md', 'database/extensions.sql'].includes(f)) {\n      error('db-root', f, "root database/ holds extensions.sql only; put it in the owning service's database/ folder")`,
    replace: `    if (f.startsWith('database/')) {\n      error('db-root', f, "there is no root database/ folder; put it in the owning service's database/ folder")`,
  },
  { file: 'infra/scripts/check-conventions.mjs', find: '(tables\\/[^/]+|(constraints|foreign-keys|', replace: '(tables\\/[^/]+|(extensions|constraints|foreign-keys|' },
  {
    file: 'controller-service/tests/lib/tenant-migrations-schema-files.test.ts',
    find: `  it('keeps the root database/ folder to extensions.sql: a table file there would never be loaded', () => {
    expect(fs.readdirSync(path.join(root, 'database')).filter(f => f.endsWith('.sql'))).toEqual(['extensions.sql'])
  })`,
    replace: `  it("loads every folder's extensions.sql before any table, none from a root database/", () => {
    for (const set of ['platform', 'tenant'] as const) {
      const files = schemaFiles(set)
      const ext = files.filter(f => path.basename(f) === 'extensions.sql')
      expect(ext.length).toBeGreaterThan(0)
      expect(files.slice(0, ext.length)).toEqual(ext)
      expect(ext.filter(f => path.dirname(path.dirname(f)) === root)).toEqual([])
    }
  })`,
  },
  // The image keeps each service's database/ (the root's is gone).
  {
    file: 'infra/deploy/next-app.Dockerfile',
    find: "# Every database/ folder (the root's and each service's), kept at its path, for the runner.\nRUN mkdir -p /db && for d in database *-service/database ",
    replace: "# Every database/ folder (each service's, each shared package's), kept at its path, for the runner.\nRUN mkdir -p /db && for d in *-service/database ",
  },
  { file: 'infra/deploy/next-app.Dockerfile', find: '# Schema and migration files: database/ and <service>/database/', replace: '# Schema and migration files: each <service>/database/' },
  // The rules, where they are written down.
  {
    file: 'CLAUDE.md',
    find: 'Root `database/` holds only `extensions.sql` and a README; any other file placed there is never loaded.',
    replace: 'There is no root `database/` folder: a folder whose SQL needs an extension has its own `extensions.sql` (`admin-service/database/extensions.sql` has all four), loaded before any table.',
  },
  {
    file: 'infra/docs/CODE_STYLE.md',
    find: '- The root `database/` folder holds `extensions.sql` and a README, nothing else.',
    replace: '- There is no root `database/` folder. A folder whose SQL needs an extension (`uuid_generate_v4`, `gin_trgm_ops`, `vector`) has an `extensions.sql` of its own; the manifest loads every one before any table.',
  },
  { file: 'infra/docs/DATABASE.md', find: '# database/\n\nOnly `extensions.sql` lives here. Every table', replace: '# Database files\n\nThere is no root `database/` folder. Every table' },
  {
    file: 'infra/docs/DATABASE.md',
    find: '<service>/database/\n  tables/<topic>.sql',
    replace: '<service>/database/\n  extensions.sql         the extensions its SQL needs, loaded before any table (IF NOT EXISTS: repeats are harmless)\n  tables/<topic>.sql',
  },
  { file: 'infra/docs/DATABASE.md', find: '(extensions, all tables,', replace: "(each folder's extensions.sql, all tables," },
  {
    file: 'infra/docs/DATABASE.md',
    find: 'A file placed directly in this folder (other than `extensions.sql`) is never loaded.',
    replace: 'A file in a root `database/` folder is never loaded; the conventions check (`[db-root]`) refuses one.',
  },
  // The workspace repo kept the root folder for its README; the extensions now come with admin-service.
  { file: 'infra/oss/repos.json', find: '"database/", ', replace: '"infra/docs/DATABASE.md", ' },
  { file: '.github/CODEOWNERS', find: '\n/database/ @AloysJehwin\n', replace: '\n' },
  {
    file: 'controller-service/src/lib/tenant-migrations-schema.ts',
    optional: true,
    find: ' * here rather than in database/extensions.sql so the migra',
    replace: ' * here rather than in the extensions.sql files so the migra',
  },
]

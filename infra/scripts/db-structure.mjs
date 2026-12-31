#!/usr/bin/env node
// Where a database's structure differs from our schema files, one line per difference, grouped by owning service.
// A release adds tables, columns, indexes and CHECKs, but never changes one that exists and adds no foreign keys,
// functions or triggers by itself; this names what is left. Reads catalogs only (db-structure.sql), so a restored
// `pg_dump --schema-only` does as well as the real thing. A difference is not a failure: the exit code stays 0.
//
//   node infra/scripts/db-structure.mjs read <url>                              the structure, one JSON object per line
//   node infra/scripts/db-structure.mjs compare <platform|tenant> <have> <empty>
//        <have>   the database: a URL, or a file `read` wrote
//        <empty>  the URL of an empty database of the same major version; our files are loaded into it
//        --warnings   also a GitHub warning per service     --links   the missing foreign keys as migration statements
//
// platform is the flagship: the platform set and the control plane's. tenant is a store's own database.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PLATFORM_ONLY, schemaFiles } from './db-files.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const LOADS = { platform: ['platform', 'control-plane'], tenant: ['tenant'] }
// Made by the release itself, not by a schema file (run-migrations.sh, app-roles.sql).
const FROM_RELEASE = new Set(['schema_migrations', 'db_login_sessions'])
const NOT_CHECKED = 'not checked against older rows (NOT VALID)'

const files = set => [...new Set(LOADS[set].flatMap(s => schemaFiles(s, ROOT)))]
const squash = s => s.replace(/\s+/g, ' ').trim()
// The release compares CHECKs the same way (schema-diff.sh): casts and brackets depend on the column's type.
const uncast = s => s?.replace(/::(text|character varying)(\[\])?/g, '')
const plainCheck = s => squash(uncast(s).replace(/[()]/g, '')).toLowerCase()
const unnamed = s => s.replace(/^(CREATE (?:UNIQUE )?INDEX )\S+ ON /, '$1ON ')
// A dump and restore writes an index's WHERE anew, with other casts; only brackets around a single value go, AND and OR keep theirs.
const unwrap = s => { const t = s.replace(/(?<!\w)\((\w+|'[^']*'|ARRAY\[[^\]]*\])\)/g, '$1'); return t === s ? s : unwrap(t) }
const plainWhere = s => { const at = s.indexOf(' WHERE '); return at === -1 ? s : s.slice(0, at) + unwrap(uncast(s.slice(at))) }
const plain = s => plainWhere(unnamed(squash(s)))

/** Table or function name → { owner, folder }: the service whose files declare it, and where its migrations go. */
export function ownersOf(sources) {
  const owners = new Map()
  for (const { file, sql } of sources) {
    const [owner, rest] = file.split('/database/')
    const flagshipOnly = rest.startsWith(`${PLATFORM_ONLY}/`) || rest.startsWith('control-plane/')
    const to = { owner, folder: `${owner}/database/${flagshipOnly ? `${PLATFORM_ONLY}/` : ''}migrations` }
    for (const m of sql.matchAll(/^\s*CREATE (?:OR REPLACE )?(?:TABLE|FUNCTION)\s+(?:IF NOT EXISTS\s+)?(?:public\.)?"?(\w+)"?/gim)) owners.set(m[1], to)
  }
  return owners
}

export const parse = text => text.split('\n').filter(l => l.startsWith('{')).map(l => JSON.parse(l))

const shape = o => (typeof o.def === 'string' ? o.def : o.def?.sql ?? '')
const same = (a, b) => (a.kind === 'check' ? plainCheck(shape(a)) === plainCheck(shape(b)) : plain(shape(a)) === plain(shape(b)))
const group = o => (o.kind === 'unique index' ? 'key' : o.kind) // a key can stand there as a unique index of the same name
const id = o => `${group(o)}|${o.table}|${o.name}`

function columnDiffs(want, have) {
  const out = []
  if (want.type !== have.type) out.push(`is ${have.type}, our files say ${want.type}`)
  if (want.notNull !== have.notNull) out.push(have.notNull ? 'is NOT NULL, our files let it be empty' : 'may be empty, our files say NOT NULL')
  if (uncast(want.default) !== uncast(have.default)) out.push(`has ${have.default ? `default ${have.default}` : 'no default'}, our files say ${want.default ?? 'none'}`)
  if (want.generated !== have.generated) out.push(`is ${have.generated ? 'generated' : 'a plain column'}, our files say ${want.generated ? 'generated' : 'a plain column'}`)
  return out
}

function functionDiff(want, have) {
  const [w, h] = [want, have].map(s => s.split('\n').map(squash).filter(Boolean))
  const at = w.findIndex((l, i) => l !== h[i])
  const i = at === -1 ? w.length : at
  return `differs from line ${i + 1}: "${h[i] ?? ''}", our files say "${w[i] ?? ''}"`
}

/** [{ kind, table, name, text, missing? }], in the order of our files' tables, then what only the database has. */
export function compare(want, have) {
  const out = []
  const say = (o, text, more) => out.push({ kind: o.kind, table: o.table, name: o.name, text, ...more })
  const tables = list => new Set(list.filter(o => o.kind === 'table').map(o => o.name))
  const [wantTables, haveTables] = [tables(want), tables(have)]
  // A table one side lacks is one line, not one for each of its columns and keys.
  const inside = (o, other) => o.kind === 'table' || o.kind === 'function' || o.kind === 'sequence' || o.kind === 'view' || other.has(o.table)
  const left = new Map(have.filter(o => inside(o, wantTables)).map(o => [id(o), o]))
  const open = []
  for (const w of want.filter(o => inside(o, haveTables))) {
    const h = left.get(id(w))
    if (!h) { open.push(w); continue }
    left.delete(id(w))
    if (w.kind === 'column') for (const text of columnDiffs(w.def, h.def)) say(w, text)
    else if (w.kind === 'function') { if (squash(w.def) !== squash(h.def)) say(w, functionDiff(w.def, h.def)) }
    else if (!same(w, h)) say(w, `is ${shape(h)}, our files say ${shape(w)}`)
    else if (w.def?.valid && !h.def.valid) say(w, w.kind === 'trigger' ? 'is switched off' : w.kind.endsWith('index') ? 'is not usable (INVALID)' : NOT_CHECKED)
  }
  for (const w of open) {
    const twin = w.def?.sql && [...left.values()].find(h => h.kind === w.kind && h.table === w.table && same(w, h))
    if (twin) { left.delete(id(twin)); say(w, `is called ${twin.name} here`) }
    else say(w, w.kind === 'column' ? `missing: ${w.def.type}` : shape(w) && w.kind !== 'function' ? `missing: ${shape(w)}` : 'missing', { missing: true })
  }
  // The number behind a serial column has no line of its own when its column is ours.
  for (const h of left.values()) if (!FROM_RELEASE.has(h.table)) say(h, `not in our files${h.def?.sql ? `: ${h.def.sql}` : ''}`)
  return out
}

const label = d => (d.table === d.name || d.kind === 'function' || d.kind === 'sequence' ? d.name : `${d.table}.${d.name}`)

/** The report's lines and, per service, its count and names. Unchecked CHECKs are one line: every release adds them so. */
export function report(diffs, owners) {
  const by = new Map()
  for (const d of diffs) {
    const o = owners.get(d.table)?.owner ?? 'in no service\'s files'
    by.set(o, [...(by.get(o) ?? []), d])
  }
  const lines = []
  const services = []
  for (const [owner, list] of [...by].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const unchecked = list.filter(d => d.kind === 'check' && d.text === NOT_CHECKED)
    const shown = list.filter(d => !unchecked.includes(d))
    if (shown.length) services.push({ owner, count: shown.length, names: shown.map(d => `${d.kind} ${label(d)}`) })
    lines.push(`${owner} (${shown.length})`)
    for (const d of shown) lines.push(`  ${d.kind} ${label(d)}: ${squash(d.text)}`)
    if (unchecked.length) lines.push(`  ${unchecked.length} CHECK(s) hold for new rows only (${NOT_CHECKED})`)
  }
  const total = services.reduce((n, s) => n + s.count, 0)
  lines.push(total ? `${total} difference(s) between the database and our schema files` : 'The database is as our schema files say')
  return { lines, services }
}

/** A missing foreign key as a migration statement: new rows are checked from now on, older ones by a later VALIDATE. */
export const linkSql = d =>
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${d.name}' AND conrelid = 'public.${d.table}'::regclass) THEN ` +
  `ALTER TABLE public.${d.table} ADD CONSTRAINT ${d.name} ${d.text.replace(/^missing: /, '').replace(/REFERENCES (?!public\.)/, 'REFERENCES public.')} NOT VALID; END IF; END $$;`

function psql(url, args, input) {
  const r = spawnSync('psql', [url, '-w', '-XAtq', ...args], {
    input, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, PGOPTIONS: `${process.env.PGOPTIONS ?? ''} -c search_path=public` },
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`psql: ${r.stderr.trim()}`)
  return r
}
const STRUCTURE = fs.readFileSync(path.join(HERE, 'db-structure.sql'), 'utf8')
export const read = url => psql(url, ['-v', 'ON_ERROR_STOP=1', '-c', STRUCTURE]).stdout

/** Our files loaded into an empty database, read back the way Postgres prints them. */
export function desired(set, empty, list = files(set)) {
  if (psql(empty, ['-c', "SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'"]).stdout.trim() !== '0') throw new Error('the database for our files is not empty')
  const errors = psql(empty, [], list.map(f => fs.readFileSync(f, 'utf8')).join('\n')).stderr.split('\n').filter(l => /ERROR:/.test(l))
  if (errors.length) console.error(`${errors.length} error(s) loading our files:\n  ${errors.slice(0, 10).join('\n  ')}`)
  return read(empty)
}

function main([mode, ...rest]) {
  const args = rest.filter(a => !a.startsWith('--'))
  if (mode === 'read' && args.length === 1) return process.stdout.write(read(args[0]))
  if (mode !== 'compare' || args.length !== 3 || !LOADS[args[0]]) throw new Error('read <url> | compare <platform|tenant> <url or file> <url of an empty database> [--warnings] [--links]')
  const [set, from, empty] = args
  const have = parse(/^postgres(ql)?:/.test(from) ? read(from) : fs.readFileSync(from, 'utf8'))
  if (!have.length) throw new Error(`${from.replace(/:[^:@/]*@/, ':…@')}: no structure in it`)
  const owners = ownersOf(files(set).map(f => ({ file: path.relative(ROOT, f), sql: fs.readFileSync(f, 'utf8') })))
  const diffs = compare(parse(desired(set, empty)), have)
  if (rest.includes('--links')) {
    const links = diffs.filter(d => d.kind === 'foreign key' && d.missing)
    for (const folder of [...new Set(links.map(d => owners.get(d.table).folder))].sort()) console.log([`-- ${folder}`, ...links.filter(d => owners.get(d.table).folder === folder).map(linkSql), ''].join('\n'))
    return
  }
  const { lines, services } = report(diffs, owners)
  console.log(lines.join('\n'))
  if (rest.includes('--warnings')) for (const s of services) console.log(`::warning title=The database differs from our schema files (${s.owner})::${s.count}: ${s.names.slice(0, 8).join(', ')}${s.count > 8 ? ` and ${s.count - 8} more (in the log)` : ''}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(e.message); process.exit(1) }
}

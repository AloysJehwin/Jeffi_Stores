#!/usr/bin/env node
// One code map per unit (lib/graph-cut.mjs) in <unit>/graphify-out/, never committed: CI builds them after every push
// to main and publishes them on branch code-maps. Building needs about 7 GB: the box or CI, never the laptop.
//   query|path|explain <unit|all> "…"   a unit's map (fetched on first use); `all` joins every map
//   uses "<name>"                       who uses it, from every unit
//   fetch [unit…] | update [unit…|all] [--force] | publish | pack [unit…] > maps.tar | unpack maps.tar
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILD_DIR, MAP_DIR, compactGraph, cutGraph, listUnits, mapFile, mergeGraphs, ownsUnit, resolveUnit, restoreSources, serializeGraph, unitsOf, usesOf } from './lib/graph-cut.mjs'
import { changedFiles, defaultBase, tryGit } from './lib/changes.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
process.chdir(ROOT)
const REMOTE = process.env.CODE_MAPS_REMOTE || 'origin'
const BRANCH = process.env.CODE_MAPS_BRANCH || 'code-maps'
const REF = `refs/remotes/${REMOTE}/${BRANCH}`
const build = path.join(ROOT, BUILD_DIR)
const whole = path.join(build, 'graph.json')
// The common graph of the old layout: a build starts from it once, until it is removed.
const LEGACY = path.join(ROOT, 'graphify-out', 'graph.json')
const UNITS = listUnits(ROOT)
const PUBLISHED = ['graph.json', 'GRAPH_REPORT.md']

const run = (args, opts = {}) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, ...opts })
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const plainFile = file => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ?? false

function fail(message) {
  console.error(`graphify: ${message}`)
  process.exit(1)
}

function graphify(args, env = process.env) {
  const res = spawnSync('graphify', args, { stdio: 'inherit', env })
  if (res.error) fail('the graphify CLI is not on PATH (pipx install graphifyy==0.8.41)')
  return res.status === 0
}

// In a Jeffi-ERP workspace each service repository carries its map, written by the export.
const exported = unit => fs.existsSync(path.join(unit, '.git')) && !!tryGit(['ls-files', '--', `${MAP_DIR}/graph.json`], unit)
const unitNamed = name => resolveUnit(name, UNITS) ?? fail(`unknown unit "${name}" (one of: ${UNITS.join(', ')})`)
const touched = () => unitsOf(changedFiles({ base: defaultBase() }).flatMap(f => [f.path, f.from].filter(Boolean)))

// ── Fetch and publish ────────────────────────────────────────────────────────────────────────

function fetchMaps(units, { quiet = false } = {}) {
  const wanted = units.filter(u => !exported(u))
  if (!wanted.length) return 0
  // No --depth: the maps commit has no parent, and a shallow mark could cut a checkout's own history.
  const res = run(['fetch', '--quiet', '--no-tags', REMOTE, `+refs/heads/${BRANCH}:${REF}`])
  if (res.status !== 0) {
    if (quiet) return 0
    fail(`couldn't fetch branch ${BRANCH} from ${REMOTE}: ${res.stderr.trim() || 'no such branch'}`)
  }
  const listed = new Set(run(['ls-tree', '-r', '--name-only', REF]).stdout.split('\n'))
  const built = run(['log', '-1', '--format=%(trailers:key=Built-At,valueonly)', REF]).stdout.trim()
  let n = 0
  for (const unit of wanted) {
    if (!listed.has(mapFile(unit))) continue
    for (const name of PUBLISHED) {
      const file = `${unit}/${MAP_DIR}/${name}`
      if (!listed.has(file)) continue
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, run(['show', `${REF}:${file}`], { encoding: 'buffer' }).stdout)
    }
    fs.writeFileSync(path.join(unit, MAP_DIR, '.built-at'), `${built}\n`)
    n++
  }
  const behind = built ? run(['rev-list', '--count', `${built}..HEAD`]).stdout.trim() : ''
  console.error(`graphify: ${n} map(s) from ${BRANCH}, built at ${built.slice(0, 9) || '?'}${behind ? `, ${behind} commit(s) behind HEAD` : ''}`)
  return n
}

function publish() {
  const files = UNITS.flatMap(u => PUBLISHED.map(n => `${u}/${MAP_DIR}/${n}`)).filter(f => fs.existsSync(f))
  if (!files.some(f => f.endsWith('/graph.json'))) fail('no maps to publish: npm run graphify:update -- all')
  // A link in place of a map could publish any file of this machine.
  const odd = files.filter(f => !plainFile(f))
  if (odd.length) fail(`not plain files: ${odd.join(', ')}`)
  const head = run(['rev-parse', 'HEAD']).stdout.trim()
  const index = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'code-maps-')), 'index')
  // CI passes the token only to this step; only the push sees it, from the environment, never on the command line.
  const { CODE_MAPS_TOKEN: token, ...clean } = process.env
  const env = {
    ...clean, GIT_INDEX_FILE: index,
    GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'jeffi-code-maps', GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || 'code-maps@users.noreply.github.com',
    GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'jeffi-code-maps', GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || 'code-maps@users.noreply.github.com',
  }
  const add = (name, blob) => run(['update-index', '--add', '--cacheinfo', `100644,${blob},${name}`], { env })
  for (const f of files) add(f, run(['hash-object', '-w', '--', f], { env }).stdout.trim())
  const readme = `# Code maps\n\nOne graphify map per unit of ${head}, built by .github/workflows/code-map.yml and replaced on every push to main.\nRead them in a checkout with \`npm run graphify:fetch\`; nothing here is merged anywhere.\n`
  add('README.md', run(['hash-object', '-w', '--stdin'], { input: readme, env }).stdout.trim())
  const tree = run(['write-tree'], { env }).stdout.trim()
  const commit = run(['commit-tree', '--no-gpg-sign', tree, '-m', `Code maps of ${head.slice(0, 9)}\n\nBuilt-At: ${head}`], { env }).stdout.trim()
  if (!commit) fail('could not write the maps commit')
  const auth = token ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}` } : {}
  const res = run(['push', '--quiet', '--force', REMOTE, `${commit}:refs/heads/${BRANCH}`], { env: { ...clean, ...auth } })
  if (res.status !== 0) fail(`push to ${BRANCH} failed: ${res.stderr.trim()}`)
  console.log(`graphify: ${files.filter(f => f.endsWith('graph.json')).length} map(s) of ${head.slice(0, 9)} published on ${BRANCH}`)
}

function pack(units) {
  const files = units.flatMap(u => PUBLISHED.map(n => `${u}/${MAP_DIR}/${n}`)).filter(f => fs.existsSync(f))
  if (!files.length) fail('no built maps to pack')
  const res = spawnSync('tar', ['-cf', '-', ...files], { stdio: ['ignore', 'inherit', 'inherit'] })
  process.exitCode = res.status ?? 1
}

// Only map files come out, whatever else the archive holds.
function unpack(file) {
  if (!file || !fs.existsSync(file)) fail('usage: npm run graphify -- unpack <maps.tar>')
  const known = new Set(UNITS.flatMap(u => PUBLISHED.map(n => `${u}/${MAP_DIR}/${n}`)))
  const names = spawnSync('tar', ['-tf', file], { encoding: 'utf8' }).stdout.split('\n').filter(n => known.has(n))
  if (!names.length) fail(`${file} holds no maps`)
  if (spawnSync('tar', ['-xf', file, ...names], { stdio: 'inherit' }).status !== 0) fail(`couldn't unpack ${file}`)
  const odd = names.filter(n => !plainFile(n))
  if (odd.length) {
    for (const n of odd) fs.rmSync(n, { force: true })
    fail(`${file} holds links or folders in place of maps: ${odd.join(', ')}`)
  }
  console.log(`graphify: ${names.filter(n => n.endsWith('graph.json')).length} map(s) unpacked`)
}

// ── Build (the box, CI) ──────────────────────────────────────────────────────────────────────

// The runner needs the Python graphify is installed in, which its launcher names.
function extract() {
  let python = process.env.GRAPHIFY_PYTHON ? [process.env.GRAPHIFY_PYTHON] : null
  if (!python) {
    const launcher = spawnSync('which', ['graphify'], { encoding: 'utf8' }).stdout?.trim()
    python = launcher ? fs.readFileSync(launcher, 'utf8').match(/^#!\s*(.+)/)?.[1].trim().split(/\s+/) : null
  }
  if (!python) fail("cannot find graphify's Python: is the graphify CLI on PATH? (or set GRAPHIFY_PYTHON)")
  const [command, ...args] = python
  const res = spawnSync(command, [...args, 'infra/scripts/lib/graphify-run.py', 'update', '.', '--force'], { stdio: 'inherit', env: { ...process.env, GRAPHIFY_OUT: build, GRAPHIFY_NO_BACKUP: '1' } })
  return !res.error && res.status === 0
}

function buildMaps(units, force) {
  if (!units.length) return console.log('graphify: no unit touched, nothing to build')
  fs.mkdirSync(build, { recursive: true })
  // Start from the last maps, so what graphify can't extract again (concepts, document links) survives.
  if (!fs.existsSync(whole)) {
    fetchMaps(UNITS.filter(u => !fs.existsSync(mapFile(u))), { quiet: true })
    const maps = UNITS.map(mapFile).filter(f => fs.existsSync(f))
    if (maps.length) fs.writeFileSync(whole, JSON.stringify(mergeGraphs(maps.map(readJson))))
    else if (fs.existsSync(LEGACY)) fs.copyFileSync(LEGACY, whole)
  }
  let before = 0
  if (fs.existsSync(whole)) {
    const seed = restoreSources(readJson(whole))
    before = seed.nodes.length
    // graphify keeps every old relation whose two ends survive, so moved code would leave stale ones behind.
    // Everything read from a file is extracted again below.
    seed.links = (seed.links ?? seed.edges ?? []).filter(l => !l.source_file)
    delete seed.edges
    fs.writeFileSync(whole, JSON.stringify(seed))
  }
  if (!extract()) fail('extraction failed; no map changed')
  const graph = readJson(whole)
  const after = graph.nodes.length
  if (!force && after < before * 0.9) fail(`${after} nodes, was ${before}; no map changed (--force if that is right)`)
  for (const unit of units) {
    if (exported(unit)) { console.log(`${unit}: its map comes from the export, left as is`); continue }
    const out = path.join(unit, MAP_DIR)
    const cut = cutGraph(graph, { owns: ownsUnit(unit) })
    fs.mkdirSync(out, { recursive: true })
    fs.rmSync(path.join(out, 'GRAPH_REPORT.md'), { force: true })
    fs.writeFileSync(path.join(out, 'graph.json'), serializeGraph(cut))
    if (!graphify(['cluster-only', unit, '--no-label', '--no-viz'], { ...process.env, GRAPHIFY_NO_BACKUP: '1' })) fail(`cluster-only failed for ${unit}`)
    fs.writeFileSync(path.join(out, 'graph.json'), compactGraph(readJson(path.join(out, 'graph.json'))))
    fs.rmSync(path.join(out, '.built-at'), { force: true })
    console.log(`${unit}: ${cut.nodes.length} nodes, ${cut.links.length} links`)
  }
  // The whole-repo extraction is not kept: the AST cache is.
  for (const name of fs.readdirSync(build)) if (!['cache', 'manifest.json'].includes(name)) fs.rmSync(path.join(build, name), { recursive: true, force: true })
}

// ── Ask ──────────────────────────────────────────────────────────────────────────────────────

function present(units) {
  const missing = units.filter(u => !exported(u) && !fs.existsSync(mapFile(u)))
  if (missing.length) fetchMaps(missing, { quiet: true })
  return units.filter(u => fs.existsSync(mapFile(u)))
}

// Every map joined, for a question across units; rebuilt when a map changes.
function joined() {
  const units = present(UNITS)
  if (!units.length) fail('no maps here: npm run graphify:fetch')
  const file = path.join(build, 'all.json')
  const newest = Math.max(...units.map(u => fs.statSync(mapFile(u)).mtimeMs))
  if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < newest) {
    fs.mkdirSync(build, { recursive: true })
    fs.writeFileSync(file, JSON.stringify(mergeGraphs(units.map(u => readJson(mapFile(u))))))
  }
  return file
}

function ask(command, [name, ...args]) {
  if (!name || !args.length) fail(`usage: npm run graphify -- ${command} <unit|all> "<text>"`)
  if (name === 'all' || name === 'root') return graphify([command, ...args, '--graph', joined()])
  const unit = unitNamed(name)
  if (!present([unit]).length) fail(`no map for ${unit}: npm run graphify:fetch (or build it on the box: npm run graphify:update -- ${unit})`)
  return graphify([command, ...args, '--graph', mapFile(unit)])
}

function uses(name) {
  if (!name) fail('usage: npm run graphify -- uses "<name>"')
  const units = present(UNITS)
  if (!units.length) fail('no maps here: npm run graphify:fetch')
  const rows = usesOf(units.map(u => [u, readJson(mapFile(u))]), name)
  if (!rows.length) return console.log(`nothing in ${units.length} map(s) uses "${name}" (graphify query all "…" searches more loosely)`)
  let unit = null
  for (const r of rows) {
    if (r.unit !== unit) console.log(`\n${(unit = r.unit)}`)
    console.log(`  ${r.file}${r.line ? `:${String(r.line).replace(/^L/, '')}` : ''}  ${r.from} --${r.relation}--> ${r.to}${r.owner !== r.unit ? ` (${r.owner})` : ''}`)
  }
}

const [command, ...rest] = process.argv.slice(2)
const names = rest.filter(a => !a.startsWith('--'))
const pick = fallback => (names.includes('all') ? UNITS : names.length ? names.map(unitNamed) : fallback())
if (command === 'update' || command === 'build') buildMaps(pick(touched), rest.includes('--force'))
else if (command === 'fetch') fetchMaps(pick(() => UNITS))
else if (command === 'publish') publish()
else if (command === 'pack') pack(pick(() => UNITS))
else if (command === 'unpack') unpack(names[0])
else if (command === 'uses') uses(names.join(' '))
else if (['query', 'path', 'explain'].includes(command)) process.exitCode = ask(command, rest) ? 0 : 1
else fail('usage: query|path|explain <unit|all> "…" | uses "<name>" | fetch [unit…] | update [unit…|all] [--force] | publish | pack [unit…] | unpack <file>')

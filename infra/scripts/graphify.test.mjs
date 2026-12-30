// One code map per unit (infra/scripts/lib/graph-cut.mjs, infra/scripts/graphify.mjs): units, cut and union, who uses what, the
// maps' trip through branch code-maps (publish, fetch, pack, unpack) and the rule that no branch commits a map.
// Temporary repositories only: no graphify, no network.  node --test infra/scripts/graphify.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compactGraph, cutGraph, listUnits, mergeGraphs, ownsUnit, resolveUnit, restoreSources, unitOf, unitsOf, usesOf } from './lib/graph-cut.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'graphify-test-'))
fs.writeFileSync(path.join(tmp, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n')
const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' }
for (const key of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'CODE_MAPS_TOKEN']) delete env[key]

const git = (cwd, ...args) => {
  const res = spawnSync('git', args, { cwd, env, encoding: 'utf8' })
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`)
  return res.stdout.trim()
}
const node = (cwd, ...args) => spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' })
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

// A whole-repo extraction: a shared package, two services that use it, a script (infra) and a concept with no file.
const WHOLE = {
  directed: false, multigraph: false, graph: {},
  nodes: [
    { id: 'debit_fn', label: 'debit()', file_type: 'code', source_file: 'infra/shared/wallet/src/debit.ts', source_location: 'L3' },
    { id: 'refund_fn', label: 'refund()', file_type: 'code', source_file: 'admin-service/src/refund.ts', source_location: 'L8' },
    { id: 'pay_fn', label: 'pay()', file_type: 'code', source_file: 'storefront-service/src/pay.ts', source_location: 'L2' },
    { id: 'core_fn', label: 'core()', file_type: 'code', source_file: 'infra/shared/store-core/src/core.ts', source_location: 'L1' },
    { id: 'report_fn', label: 'report()', file_type: 'code', source_file: 'infra/scripts/report.mjs', source_location: 'L4' },
    { id: 'wallet', label: 'Wallet', file_type: 'concept' },
    { id: 'ledger', label: 'Ledger', file_type: 'concept' },
    { id: 'alone', label: 'Alone', file_type: 'concept' },
  ],
  links: [
    { source: 'refund_fn', target: 'debit_fn', relation: 'calls', confidence: 'EXTRACTED', source_file: 'admin-service/src/refund.ts', source_location: 'L10' },
    { source: 'pay_fn', target: 'debit_fn', relation: 'calls', confidence: 'EXTRACTED', source_file: 'storefront-service/src/pay.ts', source_location: 'L7' },
    { source: 'pay_fn', target: 'core_fn', relation: 'calls', confidence: 'EXTRACTED', source_file: 'storefront-service/src/pay.ts', source_location: 'L9' },
    { source: 'report_fn', target: 'refund_fn', relation: 'calls', confidence: 'INFERRED', source_file: 'infra/scripts/report.mjs', source_location: 'L5' },
    { source: 'debit_fn', target: 'wallet', relation: 'implements', confidence: 'EXTRACTED', source_file: 'infra/shared/wallet/src/debit.ts' },
    { source: 'wallet', target: 'ledger', relation: 'part_of', confidence: 'INFERRED' },
  ],
}
const UNITS = ['admin-service', 'storefront-service', 'infra/shared/store-core', 'infra/shared', 'infra']
const cuts = () => UNITS.map(u => [u, cutGraph(structuredClone(WHOLE), { owns: ownsUnit(u) })])

test('every file has one unit: a service folder, a shared folder, or infra', () => {
  assert.equal(unitOf('admin-service/src/app/page.tsx'), 'admin-service')
  assert.equal(unitOf('translator-service/main.py'), 'translator-service')
  assert.equal(unitOf('infra/shared/store-core/src/x.ts'), 'infra/shared/store-core')
  assert.equal(unitOf('infra/shared/tenancy/src/x.ts'), 'infra/shared')
  assert.equal(unitOf('ai-gateway-service/gateway/app.py'), 'ai-gateway-service')
  assert.equal(unitOf('infra/scripts/db-files.mjs'), 'infra')
  assert.equal(unitOf('package.json'), 'infra')
  assert.equal(unitOf(undefined), 'infra')
  assert.equal(unitOf('admin-service/graphify-out/graph.json'), null)
  assert.equal(unitOf('graphify-out/graph.json'), null)
  assert.equal(unitOf('.graphify-build/cache/x.json'), null)
  assert.deepEqual(unitsOf(['infra/scripts/a.mjs', 'admin-service/a.ts', 'admin-service/b.ts', 'graphify-out/x']), ['admin-service', 'infra'])

  const root = fs.mkdtempSync(path.join(tmp, 'units-'))
  for (const dir of ['b-service', 'a-service', 'infra/shared/store-core', 'node_modules', 'docs']) fs.mkdirSync(path.join(root, dir), { recursive: true })
  write(path.join(root, 'c-service'), 'a file, not a folder')
  const units = listUnits(root)
  assert.deepEqual(units, ['a-service', 'b-service', 'infra/shared/store-core', 'infra/shared', 'infra'])
  assert.equal(resolveUnit('a', units), 'a-service')
  assert.equal(resolveUnit('store-core', units), 'infra/shared/store-core')
  assert.equal(resolveUnit('b-service/', units), 'b-service')
  assert.equal(resolveUnit('ai-platform', units), null)
})

test("a unit's map holds its code, the relations written in it, and stubs for what it reaches", () => {
  const admin = new Map(cuts()).get('admin-service')
  assert.deepEqual(admin.nodes.map(n => [n.id, !!n.external, n.unit ?? null]), [['debit_fn', true, 'infra/shared'], ['refund_fn', false, null]])
  assert.deepEqual(admin.links.map(l => `${l.source}>${l.target}`), ['refund_fn>debit_fn'])
  // The script's call into admin is written in infra, so it is infra's to tell.
  const infra = new Map(cuts()).get('infra')
  assert.deepEqual(infra.links.map(l => `${l.source}>${l.target}`), ['report_fn>refund_fn', 'wallet>ledger'])
  assert.equal(infra.nodes.find(n => n.id === 'refund_fn').unit, 'admin-service')
  // Concepts have no file: infra keeps them, with the relations between them.
  assert.deepEqual(infra.nodes.filter(n => !n.external).map(n => n.id), ['alone', 'ledger', 'report_fn', 'wallet'])
})

test('the union of every map gives back the whole graph, compact form included', () => {
  const maps = cuts().map(([, g]) => restoreSources(JSON.parse(compactGraph(g))))
  const merged = mergeGraphs(maps)
  const key = l => `${l.source}>${l.target}:${l.relation}@${l.source_file}:${l.source_location ?? ''}`
  assert.deepEqual(merged.nodes.map(n => n.id), WHOLE.nodes.map(n => n.id).sort())
  assert.deepEqual(merged.links.map(key).sort(), WHOLE.links.map(key).sort())
  for (const n of WHOLE.nodes) assert.deepEqual(merged.nodes.find(m => m.id === n.id), n)
})

test('who uses a node: every relation into it, from the unit whose file holds it', () => {
  const maps = cuts()
  assert.deepEqual(usesOf(maps, 'debit').map(r => [r.unit, r.file, r.line, r.from, r.relation, r.owner]), [
    ['admin-service', 'admin-service/src/refund.ts', 'L10', 'refund()', 'calls', 'infra/shared'],
    ['storefront-service', 'storefront-service/src/pay.ts', 'L7', 'pay()', 'calls', 'infra/shared'],
  ])
  assert.deepEqual(usesOf(maps, 'REFUND()').map(r => [r.unit, r.owner]), [['infra', 'admin-service']])
  assert.deepEqual(usesOf(maps, 'nothing'), [])
})

// A checkout with the map tooling, its own code and an origin to publish to.
function checkout() {
  const dir = fs.mkdtempSync(path.join(tmp, 'repo-'))
  const origin = `${dir}/origin.git`
  git(tmp, 'init', '--bare', '--quiet', origin)
  const work = `${dir}/work`
  git(tmp, 'clone', '--quiet', `file://${origin}`, work)
  fs.mkdirSync(path.join(work, 'infra/scripts/lib'), { recursive: true })
  for (const f of ['graphify.mjs', 'check-conventions.mjs', 'lib/graph-cut.mjs', 'lib/changes.mjs']) fs.copyFileSync(path.join(HERE, f), path.join(work, 'infra/scripts', f))
  for (const n of WHOLE.nodes.filter(n => n.source_file)) write(path.join(work, n.source_file), '// code\n')
  git(work, 'add', '-A')
  git(work, 'commit', '--quiet', '-m', 'feat: code')
  git(work, 'push', '--quiet', 'origin', 'main')
  for (const [unit, graph] of cuts()) write(path.join(work, unit, 'graphify-out/graph.json'), compactGraph(graph))
  write(path.join(work, 'admin-service/graphify-out/GRAPH_REPORT.md'), '# admin\n')
  return { origin, work, dir }
}

test('publish replaces branch code-maps with one commit; fetch and uses read it in another checkout', () => {
  const { origin, work, dir } = checkout()
  const head = git(work, 'rev-parse', 'HEAD')
  let res = node(work, 'infra/scripts/graphify.mjs', 'publish')
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /5 map\(s\) of \w+ published on code-maps/)
  const files = git(origin, 'ls-tree', '-r', '--name-only', 'code-maps').split('\n')
  assert.deepEqual(files, ['README.md', 'admin-service/graphify-out/GRAPH_REPORT.md', 'admin-service/graphify-out/graph.json',
    'infra/graphify-out/graph.json', 'infra/shared/graphify-out/graph.json', 'infra/shared/store-core/graphify-out/graph.json', 'storefront-service/graphify-out/graph.json'])
  assert.equal(git(origin, 'log', '-1', '--format=%(trailers:key=Built-At,valueonly)', 'code-maps'), head)

  write(path.join(work, 'infra/graphify-out/graph.json'), compactGraph(cutGraph(WHOLE, { owns: () => false })))
  assert.equal(node(work, 'infra/scripts/graphify.mjs', 'publish').status, 0)
  assert.equal(git(origin, 'rev-list', '--count', 'code-maps'), '1')
  assert.equal(git(origin, 'rev-list', '--count', 'main'), '1')

  const other = `${dir}/other`
  git(tmp, 'clone', '--quiet', '--single-branch', `file://${origin}`, other)
  res = node(other, 'infra/scripts/graphify.mjs', 'fetch', 'admin', 'store-core')
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stderr, /2 map\(s\) from code-maps, built at \w{9}, 0 commit\(s\) behind HEAD/)
  assert.equal(fs.readFileSync(`${other}/admin-service/graphify-out/graph.json`, 'utf8'), fs.readFileSync(`${work}/admin-service/graphify-out/graph.json`, 'utf8'))
  assert.equal(fs.readFileSync(`${other}/admin-service/graphify-out/.built-at`, 'utf8'), `${head}\n`)
  assert.ok(!fs.existsSync(`${other}/storefront-service/graphify-out`))
  assert.equal(git(other, 'status', '--porcelain', '--ignored=no', '--untracked-files=no'), '')

  // uses fetches the maps it lacks.
  res = node(other, 'infra/scripts/graphify.mjs', 'uses', 'debit')
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /admin-service\n {2}admin-service\/src\/refund\.ts:10 {2}refund\(\) --calls--> debit\(\) \(infra\/shared\)/)
  assert.match(res.stdout, /storefront-service\/src\/pay\.ts:7 {2}pay\(\) --calls--> debit\(\) \(infra\/shared\)/)
  assert.ok(fs.existsSync(`${other}/storefront-service/graphify-out/graph.json`))
})

test('pack and unpack carry maps; links in place of a map are refused on both ends', () => {
  const { work, dir } = checkout()
  const tar = `${dir}/maps.tar`
  const packed = spawnSync(process.execPath, ['infra/scripts/graphify.mjs', 'pack', 'admin', 'packages'], { cwd: work, env })
  assert.equal(packed.status, 0, `${packed.stderr}`)
  fs.writeFileSync(tar, packed.stdout)
  const before = fs.readFileSync(`${work}/admin-service/graphify-out/graph.json`, 'utf8')
  fs.rmSync(`${work}/admin-service/graphify-out`, { recursive: true })
  fs.rmSync(`${work}/infra/shared/graphify-out`, { recursive: true })
  let res = node(work, 'infra/scripts/graphify.mjs', 'unpack', tar)
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /2 map\(s\) unpacked/)
  assert.equal(fs.readFileSync(`${work}/admin-service/graphify-out/graph.json`, 'utf8'), before)

  // An archive whose "map" is a link to a file of the machine.
  const evil = `${dir}/evil`
  write(`${evil}/secret.txt`, 'token\n')
  fs.mkdirSync(`${evil}/admin-service/graphify-out`, { recursive: true })
  fs.symlinkSync(`${evil}/secret.txt`, `${evil}/admin-service/graphify-out/graph.json`)
  assert.equal(spawnSync('tar', ['-cf', `${dir}/evil.tar`, 'admin-service/graphify-out/graph.json', 'secret.txt'], { cwd: evil }).status, 0)
  res = node(work, 'infra/scripts/graphify.mjs', 'unpack', `${dir}/evil.tar`)
  assert.equal(res.status, 1)
  assert.match(res.stderr, /links or folders in place of maps: admin-service\/graphify-out\/graph\.json/)
  assert.ok(!fs.existsSync(`${work}/admin-service/graphify-out/graph.json`))
  assert.ok(!fs.existsSync(`${work}/secret.txt`))

  fs.symlinkSync(`${evil}/secret.txt`, `${work}/admin-service/graphify-out/graph.json`)
  res = node(work, 'infra/scripts/graphify.mjs', 'publish')
  assert.equal(res.status, 1)
  assert.match(res.stderr, /not plain files: admin-service\/graphify-out\/graph\.json/)
})

test('no branch commits a map; removing the old common graph is allowed', () => {
  const { work } = checkout()
  write(`${work}/graphify-out/graph.json`, '{}\n')
  git(work, 'add', 'graphify-out/graph.json')
  git(work, 'commit', '--quiet', '-m', 'chore: the old common graph')
  const check = () => node(work, 'infra/scripts/check-conventions.mjs', '--staged')

  git(work, 'rm', '--quiet', 'graphify-out/graph.json')
  let res = check()
  assert.equal(res.status, 0, res.stdout)

  git(work, 'add', '--force', 'admin-service/graphify-out/graph.json')
  write(`${work}/.graphify-build/manifest.json`, '{}\n')
  git(work, 'add', '--force', '.graphify-build/manifest.json')
  res = check()
  assert.equal(res.status, 1)
  assert.match(res.stdout, /graphify\s+admin-service\/graphify-out\/graph\.json: code maps are built by CI/)
  assert.match(res.stdout, /graphify\s+\.graphify-build\/manifest\.json: code maps are built by CI/)
})

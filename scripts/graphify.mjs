#!/usr/bin/env node
// The merged graph (graphify-out/) is a whole-repo extraction; each service's graph is cut from it (gitignored).
//   npm run graphify:update -- [service…|all] [--force]   re-extract, then cut the services named (default: touched)
//   npm run graphify:split  -- [service…]                 cut again without extracting (default: all)
//   npm run graphify -- query|path|explain <service|root> "…"
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MERGED_DIR, UNITS, compactGraph, cutGraph, ownsUnit, resolveUnit, restoreSources, serializeGraph, unitsOf } from './lib/graph-cut.mjs'
import { changedFiles, defaultBase, tryGit } from './lib/changes.mjs'

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
const merged = path.join(MERGED_DIR, 'graph.json')
const cutDir = unit => path.join(unit, 'graphify-out')
const stampOf = () => { const s = fs.statSync(merged); return `${s.size}:${Math.round(s.mtimeMs)}` }

// In a Jeffi-ERP workspace each service repository carries its graph, written by the export.
const exported = unit => fs.existsSync(unit) && !!tryGit(['ls-files', '--', 'graphify-out/graph.json'], unit)

function fail(message) {
  console.error(`graphify: ${message}`)
  process.exit(1)
}

function graphify(args) {
  const run = spawnSync('graphify', args, { stdio: 'inherit' })
  if (run.error) fail('the graphify CLI is not on PATH')
  return run.status === 0
}

// The runner needs the Python graphify is installed in, which its launcher names.
function extract() {
  let python = process.env.GRAPHIFY_PYTHON ? [process.env.GRAPHIFY_PYTHON] : null
  if (!python) {
    const launcher = spawnSync('which', ['graphify'], { encoding: 'utf8' }).stdout?.trim()
    python = launcher ? fs.readFileSync(launcher, 'utf8').match(/^#!\s*(.+)/)?.[1].trim().split(/\s+/) : null
  }
  if (!python) fail("cannot find graphify's Python: is the graphify CLI on PATH? (or set GRAPHIFY_PYTHON)")
  const [command, ...args] = python
  const run = spawnSync(command, [...args, 'scripts/lib/graphify-run.py', 'update', '.', '--force'], { stdio: 'inherit' })
  return !run.error && run.status === 0
}

const unitNamed = name => resolveUnit(name) ?? fail(`unknown service "${name}" (one of: ${UNITS.join(', ')})`)
const allUnits = () => UNITS.filter(u => fs.existsSync(u))
const touched = () => unitsOf(changedFiles({ base: defaultBase() }).flatMap(f => [f.path, f.from].filter(Boolean)))
const pick = (names, fallback) => (names.includes('all') ? allUnits() : names.length ? names.map(unitNamed) : fallback())

// report: false skips clustering and GRAPH_REPORT.md, for a quick cut ahead of a query.
function split(units, { report = true } = {}) {
  if (!units.length) return console.log('graphify: no service touched, nothing to cut')
  if (!fs.existsSync(merged)) fail(`${merged} is missing: run npm run graphify:update`)
  const graph = JSON.parse(fs.readFileSync(merged, 'utf8'))
  const stamp = stampOf()
  for (const unit of units) {
    if (exported(unit)) {
      console.log(`${unit}: its graph comes from the export, left as is`)
      continue
    }
    const out = cutDir(unit)
    const cut = cutGraph(graph, { owns: ownsUnit(unit) })
    fs.mkdirSync(out, { recursive: true })
    fs.rmSync(path.join(out, 'GRAPH_REPORT.md'), { force: true })
    fs.writeFileSync(path.join(out, 'graph.json'), serializeGraph(cut))
    console.log(`${unit}: ${cut.nodes.length} nodes, ${cut.links.length} links`)
    if (report && !graphify(['cluster-only', unit, '--no-label', '--no-viz'])) fail(`cluster-only failed for ${unit}`)
    fs.writeFileSync(path.join(out, '.cut'), stamp)
  }
}

function update(force) {
  const backup = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'graph-')), 'graph.json')
  let before = 0
  if (fs.existsSync(merged)) {
    fs.copyFileSync(merged, backup)
    const graph = restoreSources(JSON.parse(fs.readFileSync(merged, 'utf8')))
    before = graph.nodes.length
    // graphify keeps every old relation whose two ends survive, so moved code leaves stale ones behind.
    // Everything read from a file is extracted again below.
    graph.links = (graph.links ?? []).filter(l => !l.source_file)
    fs.writeFileSync(merged, JSON.stringify(graph))
  }
  const restore = message => {
    if (before) fs.copyFileSync(backup, merged)
    fail(message)
  }
  if (!extract()) restore('update failed; graph restored')
  const graph = JSON.parse(fs.readFileSync(merged, 'utf8'))
  const after = graph.nodes.length
  if (!force && after < before * 0.9) restore(`${after} nodes, was ${before}; graph restored (--force if that is right)`)
  fs.writeFileSync(merged, compactGraph(graph))
  fs.rmSync(path.dirname(backup), { recursive: true, force: true })
}

function ask(command, [name, ...args]) {
  if (!name || !args.length) fail(`usage: npm run graphify -- ${command} <service|root> "<text>"`)
  if (name === 'root') return graphify([command, ...args])
  const unit = unitNamed(name)
  const stamp = path.join(cutDir(unit), '.cut')
  if (!exported(unit) && (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== stampOf())) split([unit], { report: false })
  return graphify([command, ...args, '--graph', path.join(cutDir(unit), 'graph.json')])
}

const [command, ...rest] = process.argv.slice(2)
const names = rest.filter(a => !a.startsWith('--'))
if (command === 'update') {
  const units = pick(names, touched)
  update(rest.includes('--force'))
  split(units)
} else if (command === 'split') {
  split(pick(names, allUnits))
} else if (['query', 'path', 'explain'].includes(command)) {
  process.exitCode = ask(command, rest) ? 0 : 1
} else {
  fail('usage: update [service…|all] [--force] | split [service…] | query|path|explain <service|root> "…"')
}

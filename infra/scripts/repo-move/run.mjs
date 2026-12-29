#!/usr/bin/env node
// Moves every service into its own <name>-service folder and the rest under infra/ (layout.mjs), then rewrites the
// paths files name: plan | move | rewrite | check, from the root, a commit after move and after rewrite (README.md).
// --log <file> keeps the full record (default: the temp folder); --force skips the clean-tree check.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DISSOLVED, KEPT, RETIRED, leftAlone, ordered, unmapPath } from './layout.mjs'
import { makeContext } from './paths.mjs'
import { kindOf, rewriteText } from './rewrite.mjs'
import { applyPatches } from './patches.mjs'
import { patchState, residuals, summarize } from './check.mjs'
import { SERVICE_NOTES } from './service-notes.mjs'
import { extensionFiles, missingExtensionFiles } from './database.mjs'

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts })
const [cmd = 'plan', ...rest] = process.argv.slice(2)
const option = name => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)
const logFile = option('--log') ?? path.join(os.tmpdir(), `repo-move-${cmd}.json`)
const exists = p => fs.existsSync(p)
const tracked = () => git(['ls-files', '-z']).split('\0').filter(Boolean)
// This folder describes the old layout on purpose, and .claude/ is left alone: never rewritten, never checked.
const own = () => {
  const dir = path.relative(process.cwd(), path.dirname(fileURLToPath(import.meta.url))).split(path.sep).join('/')
  return f => f.startsWith(`${dir}/`) || leftAlone(f)
}

// Text of a tracked file, or null for a link, a folder or a binary.
function read(file) {
  try {
    if (!fs.lstatSync(file).isFile()) return null
    const buf = fs.readFileSync(file)
    return buf.includes(0) ? null : buf.toString('utf8')
  } catch {
    return null
  }
}

function requireClean() {
  if (rest.includes('--force')) return
  const dirty = git(['status', '--porcelain', '--untracked-files=no']).trim()
  if (dirty) throw new Error(`commit or set aside these changes first (or --force):\n${dirty}`)
}

function plan() {
  const files = tracked()
  for (const [from, to] of ordered()) {
    const n = files.filter(f => f === from || f.startsWith(`${from}/`)).length
    const state = exists(from) ? (exists(to) ? 'CLASH' : 'to move') : exists(to) ? 'done' : 'absent'
    console.log(`${state.padEnd(8)} ${from} -> ${to}${n ? `  (${n} files)` : ''}`)
  }
  for (const r of RETIRED) console.log(`remove   ${r}/  (${files.filter(f => f.startsWith(`${r}/`)).length} tracked files)`)
  for (const d of DISSOLVED) console.log(`dissolve ${d}/  (each file above goes to its owner; a service's own ${d}/ stays)`)
  console.log('\nstays at the root:')
  for (const [what, why] of Object.entries(KEPT)) console.log(`  ${what}: ${why}`)
}

function move() {
  requireClean()
  for (const [from, to] of ordered()) {
    if (!exists(from)) {
      console.log(`${exists(to) ? 'done   ' : 'absent '} ${from} -> ${to}`)
      continue
    }
    if (!git(['ls-files', '--', from]).trim()) {
      console.log(`empty   ${from} (what it held moved already)`)
      continue
    }
    if (exists(to)) throw new Error(`${to} exists already; ${from} can't move there`)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    git(['mv', from, to])
    console.log(`moved   ${from} -> ${to}`)
  }
  for (const r of RETIRED) {
    if (!git(['ls-files', '--', r]).trim()) continue
    git(['rm', '-r', '-q', '--sparse', '--', r])
    console.log(`removed ${r}/ from git (the maps are built by CI and fetched)`)
  }
  console.log('\nNext: git commit -m "refactor(repo): every service in its own folder, the rest under infra/"')
  console.log('then:  node infra/scripts/repo-move/run.mjs rewrite')
}

function rewrite() {
  requireClean()
  const files = tracked()
  const ctx = makeContext(files)
  const mine = own()
  const missed = []
  const changed = []
  for (const file of files) {
    if (kindOf(file) === 'none' || mine(file)) continue
    const text = read(file)
    if (text == null) continue
    const patched = applyPatches(file, text)
    missed.push(...patched.missed)
    const out = rewriteText({ old: unmapPath(file), new: file }, patched.text, ctx).text
    if (out === text) continue
    fs.writeFileSync(file, out)
    changed.push(file)
  }
  for (const [file, body] of Object.entries(SERVICE_NOTES)) {
    if (!exists(path.dirname(file)) || exists(file)) continue
    fs.writeFileSync(file, body)
    changed.push(file)
  }
  for (const [file, body] of Object.entries(extensionFiles(exists, read))) {
    fs.writeFileSync(file, body)
    changed.push(file)
  }
  for (let i = 0; i < changed.length; i += 500) git(['add', '--', ...changed.slice(i, i + 500)])
  fs.writeFileSync(logFile, JSON.stringify({ changed, missed, log: ctx.log }, null, 1))
  const counts = {}
  for (const e of ctx.log) counts[e.rule] = (counts[e.rule] ?? 0) + 1
  console.log(`rewrote ${changed.length} files (staged); record in ${logFile}`)
  console.log(Object.entries(counts).map(([k, v]) => `  ${k}: ${v}`).join('\n'))
  for (const p of missed) console.log(`${p.optional ? 'optional' : 'REQUIRED'} patch not applied: ${p.file}: ${String(p.find ?? p.re).split('\n')[0].slice(0, 100)}`)
  console.log('\nNext: node infra/scripts/repo-move/run.mjs check, then git commit -m "refactor(repo): paths follow the new layout"')
}

function check() {
  const files = tracked()
  const mine = own()
  const found = residuals(files.filter(f => !mine(f)), read, makeContext(files))
  const { text, failed } = summarize(found, [...patchState(exists, read), ...missingExtensionFiles(exists)])
  fs.writeFileSync(logFile, JSON.stringify(found, null, 1))
  console.log(`${text}\n\nevery line: ${logFile}`)
  process.exitCode = failed ? 1 : 0
}

const commands = { plan, move, rewrite, check }
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!commands[cmd]) {
    console.error('usage: run.mjs plan | move | rewrite | check [--log <file>] [--force]')
    process.exit(2)
  }
  process.chdir(git(['rev-parse', '--show-toplevel']).trim())
  commands[cmd]()
}

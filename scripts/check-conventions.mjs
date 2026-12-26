#!/usr/bin/env node
// The house rules that can be checked on a diff (docs/CODE_STYLE.md). No dependencies.
//   npm run check:conventions [-- --base <ref>]   branch + working tree against feat/feature-release or main
//     --staged           the index only (pre-commit)
//     --message <file>   one commit message (commit-msg)
//     --ci               pull request run: base HEAD^1, PR_TITLE, leaves out checks that have their own job
//     --repo <name>      a Jeffi-ERP repository inside an assembled workspace
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changedFiles, defaultBase, git, tryGit } from './lib/changes.mjs'
import { unitOf } from './lib/graph-cut.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TITLE = /^(feat|fix|perf|refactor|revert|docs|test|ci|build|chore)(\([a-z0-9._/,+ -]+\))?!?: .+/
const TITLE_EXEMPT = /^(Merge |Revert "|fixup! |squash! )/
const CODE = /\.(tsx?|[cm]?jsx?|py|sh|kt|java|swift|go|rs|c|cc|cpp|h)$/
// A graph written by a bare `graphify update`: indented, or with ids and paths from someone's machine.
const BARE_GRAPH = /^\{\n|"source_file":\s?"\/|"(ref_)?(users|home)_[a-z0-9]+_[a-z0-9_]*?(jeffi_storess?_site|claude_worktrees)_/
const SECRET_FILE = /(^|\/)(\.env(\.[^/]*)?|[^/]*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|ed25519)|(credentials|service[-_]account)[^/]*\.json)$/
const SECRET_FILE_OK = /\.(example|sample|template)$/
const SECRET_TEXT = /^\s*-----BEGIN [A-Z ]*PRIVATE KEY-----\s*$|PRIVATE KEY-----(\\n)+[A-Za-z0-9+/]{20}|\bAKIA[0-9A-Z]{16}\b|\bsk-(ant|proj)-[A-Za-z0-9_-]{32,}|\bghp_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}|\bxox[abprs]-[0-9A-Za-z-]{20,}|\brzp_live_[A-Za-z0-9]{14}\b|\bAIza[0-9A-Za-z_-]{35}\b/
const FORMATTER_FILE = /(^|\/)(\.prettierrc[^/]*|prettier\.config\.[cm]?[jt]s|biome\.jsonc?|\.?dprint\.jsonc?)$/
const FORMATTER_DEP = /"(prettier|prettier-plugin-[^"]+|@prettier\/[^"]+|@biomejs\/biome|dprint)"\s*:|:\s*".*\b(prettier|biome|dprint)\b.*(--write|\bfmt\b|\bformat\b)/
const DB_LAYOUT = /^(((platform-only|control-plane)\/)*(tables\/[^/]+|(constraints|foreign-keys|indexes|functions|triggers)|(seeds|migrations)\/.+)\.sql|legacy\/.+)$/
// What the release's schema diff never adds to the flagship (deploy/schema-diff.sh).
const DB_BY_HAND = /^[^/]+\/database\/((platform-only|control-plane)\/)*(foreign-keys|functions|triggers)\.sql$/
const DB_BY_HAND_NAME = /\bADD CONSTRAINT "?(\w+)|^\s*CREATE (?:OR REPLACE )?(?:FUNCTION (?:public\.)?|TRIGGER )"?(\w+)/i
// A hand-made unit superscript (a sup tag around 2 or 3), or a regex that rewrites a label's trailing 2 or 3 ("Pack of 12" → 1²).
const UNIT_SUPERSCRIPT = /<sup>[23]<\/sup>|[23]\$\/\s*[,)]/
const ADMIN_ROUTE = /^(admin|controller)-service\/src\/app\/api\/.*\/?admin\/.*route\.tsx?$/
// A call that reads like an authorization check, or a note saying where it happens.
const GATE = /\b\w*(Scope|Admin|Guard|Gate|Denial|Staff|Infrastructure|Owner|ServiceAccount|CronRequest|CronSecret)\s*\(|\b(actor|driveActor|adminChat|adminFor|ecomOverviewGet|proxyAdmin\w+)\s*\(|CRON_SECRET|\/\/ gate: \S/

const argv = process.argv.slice(2)
const flag = name => argv.includes(`--${name}`)
const value = name => (flag(name) ? argv[argv.indexOf(`--${name}`) + 1] : undefined)
// A Jeffi-ERP pull request check runs the same command a contributor runs; Actions tells them apart.
const ci = flag('ci') || (flag('repo') && !!process.env.GITHUB_ACTIONS)
const staged = flag('staged')

const errors = []
const warnings = []
const error = (rule, file, message) => errors.push({ rule, file, message })
const warn = (rule, file, message) => warnings.push({ rule, file, message })

const titleProblem = (rule, title) => {
  if (!TITLE.test(title) && !TITLE_EXEMPT.test(title)) error(rule, '', `"${title}" is not type(scope): subject (feat fix perf refactor revert docs test ci build chore)`)
}

function report() {
  const github = !!process.env.GITHUB_ACTIONS
  for (const [level, list] of [['error', errors], ['warning', warnings]]) {
    for (const { rule, file, message } of list) {
      if (github) console.log(`::${level} title=${rule}${file ? `,file=${file}` : ''}::${message}`)
      console.log(`${level.padEnd(7)} ${rule.padEnd(14)} ${file ? `${file}: ` : ''}${message}`)
    }
  }
  console.log(errors.length ? `\nconventions: ${errors.length} error(s), ${warnings.length} warning(s). See docs/CODE_STYLE.md.`
    : `conventions: ok${warnings.length ? ` (${warnings.length} warning(s))` : ''}`)
  process.exit(errors.length ? 1 : 0)
}

if (flag('message')) {
  const subject = fs.readFileSync(value('message'), 'utf8').split('\n').find(l => l.trim() && !l.startsWith('#'))
  if (subject) titleProblem('commit-title', subject.trim())
  report()
}

// In a Jeffi-ERP workspace each repository is its own checkout; paths are reported as in the monorepo.
let prefix = ''
if (flag('repo')) {
  const { repos } = JSON.parse(fs.readFileSync(path.join(ROOT, 'oss/repos.json'), 'utf8'))
  const repo = repos.find(r => r.name === value('repo'))
  if (!repo) {
    console.error(`conventions: no repository named ${value('repo')} in oss/repos.json`)
    process.exit(2)
  }
  prefix = repo.path ? `${repo.path}/` : ''
}
const cwd = path.join(ROOT, prefix)
const mirror = flag('repo')

const base = value('base') ?? (staged ? 'HEAD' : ci ? 'HEAD^1' : defaultBase(cwd))
if (!staged && !tryGit(['rev-parse', '--verify', `${base}^{commit}`], cwd)) {
  console.error(`conventions: no commit ${base} to compare with (a shallow checkout needs fetch-depth: 2)`)
  process.exit(2)
}

const generated = f => /(^|\/)graphify-out\//.test(f)
const local = p => p.slice(prefix.length)
const everything = changedFiles({ base, staged, cwd }).map(f => ({ ...f, path: prefix + f.path, from: f.from && prefix + f.from }))
const changed = everything.filter(f => !generated(f.path))
const present = changed.filter(f => f.status !== 'D')
const added = present.filter(f => 'ARC'.includes(f.status))
const read = file => {
  try {
    return staged ? git(['show', `:${local(file)}`], cwd) : fs.readFileSync(path.join(ROOT, file), 'utf8')
  } catch { return '' }
}

// file -> [{ removed: [], added: [] }] per hunk; untracked files count as one added hunk.
function hunks() {
  const out = new Map()
  const diff = git(['-c', 'core.quotepath=false', 'diff', '--unified=0', '--no-color', '--no-ext-diff', '-M',
    ...(staged ? ['--cached'] : [base]), '--', '.', ':(exclude,glob)**/graphify-out/**', ':(exclude,glob)**/package-lock.json'], cwd)
  let file = null
  let hunk = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) { file = null; hunk = null }
    else if (!hunk && line.startsWith('+++ ')) file = line === '+++ /dev/null' ? null : prefix + line.slice(6).replace(/\t$/, '')
    else if (file && line.startsWith('@@')) {
      hunk = { removed: [], added: [] }
      if (!out.has(file)) out.set(file, [])
      out.get(file).push(hunk)
    } else if (hunk && line.startsWith('+')) hunk.added.push(line.slice(1))
    else if (hunk && line.startsWith('-')) hunk.removed.push(line.slice(1))
  }
  for (const f of added) if (!out.has(f.path) && !f.from) out.set(f.path, [{ removed: [], added: read(f.path).split('\n') }])
  return out
}
const diffs = hunks()
const addedLines = file => (diffs.get(file) ?? []).flatMap(h => h.added)

function secrets() {
  for (const { path: f } of added) {
    if (SECRET_FILE.test(f) && !SECRET_FILE_OK.test(f)) error('secret-file', f, 'env and key files are never committed')
  }
  for (const [f] of diffs) {
    if (addedLines(f).some(l => SECRET_TEXT.test(l) && !/EXAMPLE|not-a-secret/.test(l))) {
      error('secret-text', f, 'looks like a real key; remove it and rotate it (a fake one: mark the line not-a-secret)')
    }
  }
}

function database() {
  for (const { path: f } of added) {
    if (f.startsWith('database/') && !['database/README.md', 'database/extensions.sql'].includes(f)) {
      error('db-root', f, "root database/ holds extensions.sql only; put it in the owning service's database/ folder")
      continue
    }
    const sql = f.match(/^[^/]+\/database\/(.+\.sql)$/)
    if (!sql) continue
    if (!DB_LAYOUT.test(sql[1])) error('db-layout', f, 'not a place scripts/db-files.mjs loads from (database/README.md)')
    if (!/(^|\/)migrations\//.test(sql[1]) || sql[1].startsWith('legacy/')) continue
    const name = path.basename(f)
    if (!/^\d{4}-\d{2}-\d{2}_[\w-]+\.sql$/.test(name)) error('db-migration', f, 'name it YYYY-MM-DD_what.sql')
    const same = git(['ls-files', '--cached', '--others', '--exclude-standard', `*migrations/*${name}`], cwd).split('\n')
      .filter(o => path.basename(o) === name)
    if (same.length > 1) error('db-migration', f, `another migration is already named ${name}`)
    if (/\b(CREATE TABLE|ADD COLUMN|CREATE( UNIQUE)? INDEX)\b/i.test(read(f))) {
      warn('db-migration', f, 'new tables, columns and indexes go in the schema files, not a migration')
    }
  }
  const byHand = present.filter(f => DB_BY_HAND.test(f.path))
  if (mirror || !byHand.length) return
  const brought = ['deploy/k8s/db/manual.sql', ...git(['ls-files', '--cached', '--others', '--exclude-standard', '*/migrations/*.sql'], cwd).split('\n')]
    .map(read).join('\n')
  for (const { path: f, from } of byHand) {
    const before = tryGit(['show', `${base}:${local(from ?? f)}`], cwd) ?? ''
    const names = addedLines(f).map(l => l.match(DB_BY_HAND_NAME)?.slice(1).find(Boolean)).filter(Boolean)
    for (const name of new Set(names)) {
      const named = new RegExp(`\\b${name}\\b`)
      if (!named.test(before) && !named.test(brought)) error('db-release', f, `${name}: the release adds no foreign keys, functions or triggers to the main database by itself; add it to deploy/k8s/db/manual.sql or a migration`)
    }
  }
}

function formatting() {
  for (const { path: f } of added) if (FORMATTER_FILE.test(f)) error('formatter', f, 'the code is deliberately unformatted; no formatter config')
  const squash = lines => lines.join('').replace(/\s+/g, '').replace(/["`]/g, "'").replace(/;/g, '').replace(/,(?=[\]})])/g, '')
  for (const [f, list] of diffs) {
    if (f.endsWith('package.json') && addedLines(f).some(l => FORMATTER_DEP.test(l))) error('formatter', f, 'no formatter dependency or script')
    if (!CODE.test(f)) continue
    const churn = list.filter(h => h.removed.length && squash(h.removed) === squash(h.added)).reduce((n, h) => n + h.removed.length, 0)
    if (churn >= 20) warn('reformat', f, `${churn} lines changed in formatting only; keep them as they were`)
  }
}

function adminScopes() {
  for (const { path: f, status, from } of present) {
    if (!ADMIN_ROUTE.test(f) || GATE.test(read(f))) continue
    if (status === 'A') error('admin-scope', f, 'no visible scope check: gate each handler, or say where it is with `// gate: <where>`')
    else if (GATE.test(tryGit(['show', `${base}:${local(from ?? f)}`], cwd))) error('admin-scope', f, 'its scope check was removed')
  }
}

function style() {
  const scanned = /^packages\/store-core\/src\/(components|lib\/site\/code)\//
  for (const [f] of diffs) {
    if (!CODE.test(f) || /(^|\/)(tests?|integration-tests|ui-tests)\//.test(f)) continue
    const lines = addedLines(f)
    if (f.startsWith('packages/store-core/src/') && !scanned.test(f) && f.endsWith('.tsx') && lines.some(l => /className=/.test(l))) {
      warn('tailwind', f, 'Tailwind does not scan this folder; a class used only here gets no CSS')
    }
    if (lines.some(l => /\p{Emoji_Presentation}/u.test(l))) warn('emoji', f, 'no emoji in code or UI copy')
    if (!f.endsWith('api-contracts/src/unit-symbol.ts') && lines.some(l => UNIT_SUPERSCRIPT.test(l))) {
      error('unit-symbol', f, 'write unit labels with unitSymbol() from @jeffi/api-contracts; never superscript a trailing digit')
    }
    let run = 0
    let longest = 0
    for (const l of lines) longest = Math.max(longest, run = /^\s*(\/\/|\*|\/\*|#\s)/.test(l) ? run + 1 : 0)
    if (longest > 8) warn('comments', f, `a ${longest}-line comment block was added; keep comments short`)
  }
  for (const { path: f, status } of added) {
    if (status === 'A' && CODE.test(f) && read(f).split('\n').length > 501) warn('file-size', f, 'over 500 lines')
  }
}

// Phones (docs/MOBILE_UI.md): a changed file gains no control that sizes itself on phones; the list only goes down.
async function controls() {
  if (mirror || !fs.existsSync(path.join(ROOT, 'scripts/phone-controls.mjs'))) return
  const pc = await import('./phone-controls.mjs')
  const touched = present.filter(f => f.path.endsWith('.tsx') && pc.ROOTS.some(r => f.path.startsWith(`${r}/`)) && !pc.SKIP.some(re => re.test(f.path)))
  if (!touched.length && !changed.some(f => f.path === pc.LIST)) return
  const now = pc.counts()
  const list = pc.readList(read(pc.LIST) || null) ?? new Map()
  const was = tryGit(['show', `${base}:${pc.LIST}`], cwd)
  const before = was ? pc.readList(was) : null
  if (before) for (const [f, n] of list) {
    const from = changed.find(c => c.path === f)?.from
    const old = before.get(f) ?? (from && before.get(from)) ?? 0
    if (n > old) error('control-size', pc.LIST, `${f}: ${n} allowed, it was ${old}; the counts only go down`)
  }
  for (const { path: f } of touched) {
    const n = now.get(f) ?? 0
    const allowed = list.get(f) ?? 0
    if (n > allowed) error('control-size', f, `${n} control(s) size themselves on phones, ${allowed} allowed: node scripts/phone-controls.mjs ${f} (docs/MOBILE_UI.md)`)
    else if (n < allowed) warn('control-size', f, `${n} left, the list allows ${allowed}: node scripts/phone-controls.mjs --prune`)
  }
}

function titles() {
  const title = value('title') ?? process.env.PR_TITLE
  if (title) titleProblem('pr-title', title)
  // Pull requests are squash-merged under their title, so CI and the mirrors check only that.
  if (ci || staged || mirror) return
  for (const subject of tryGit(['log', '--no-merges', '--format=%s', `${base}..HEAD`], cwd).split('\n').filter(Boolean)) {
    titleProblem('commit-title', subject)
  }
}

function graph() {
  if (mirror) return
  for (const f of everything) {
    if (f.status !== 'D' && /^(.+-service|ai-platform|packages(\/[^/]+)?)\/graphify-out\//.test(f.path)) {
      error('graphify', f.path, 'per-service graphs are generated and gitignored; do not commit them')
    }
  }
  const committed = everything.some(f => f.status !== 'D' && f.path === 'graphify-out/graph.json')
  if (committed && BARE_GRAPH.test(read('graphify-out/graph.json'))) {
    error('graphify', 'graphify-out/graph.json', 'written by a bare graphify run (oversized, local paths): npm run graphify:update')
  }
  const manifestFile = path.join(ROOT, 'graphify-out/manifest.json')
  if (!fs.existsSync(manifestFile)) return
  const manifest = JSON.parse(read('graphify-out/manifest.json') || '{}')
  const inGraph = f => CODE.test(f) && !f.endsWith('.cjs') && unitOf(f)
  const stale = []
  for (const f of changed) {
    if (f.status === 'D') { if (inGraph(f.path) && manifest[f.path]) stale.push(f.path); continue }
    if (f.from && f.status === 'R' && inGraph(f.from) && manifest[f.from]) stale.push(f.from)
    if (!inGraph(f.path)) continue
    const entry = manifest[f.path]
    if (entry?.ast_hash !== createHash('md5').update(read(f.path)).digest('hex')) stale.push(f.path)
  }
  if (!stale.length) return
  // Work branches refresh the graph once they are merged; a release into main has to carry it. A hotfix back-merge
  // (docs/HOTFIX.md) carries live code as is: the next work branch refreshes the graph.
  const head = process.env.HEAD_REF ?? ''
  const release = ci && process.env.BASE_REF === 'main' && !head.startsWith('oss/') && !head.startsWith('backmerge/')
  const units = [...new Set(stale.map(unitOf))]
  ;(release ? error : warn)('graphify', '', `graph is behind ${stale.length} file(s), e.g. ${stale[0]}: npm run graphify:update -- ${units.join(' ')} (commit graphify-out/)`)
}

// Checks that already exist; CI runs each in its own job.
function existing() {
  if (ci || staged || mirror) return
  const run = (rule, when, command, args, hint) => {
    if (!changed.some(when) || !fs.existsSync(path.join(ROOT, args.find(a => a.startsWith('scripts/')) ?? 'package.json'))) return
    const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' })
    if (result.status !== 0) {
      process.stdout.write(`${result.stdout}${result.stderr}`)
      error(rule, '', hint)
    }
  }
  const source = f => /^([a-z-]+-service|packages\/[a-z-]+)\/src\//.test(f.path) && CODE.test(f.path)
  const moved = pattern => f => 'ADRC'.includes(f.status) && pattern.test(f.path)
  run('owners', source, 'node', ['scripts/component-owners.mjs', '--check'], 'run: node scripts/component-owners.mjs')
  run('anchors', f => source(f) || f.path.startsWith('packages/i18n/messages/en/'), 'node', ['scripts/component-anchors.mjs', '--check'], 'run: npm run anchors:index')
  run('component-test', moved(/\.tsx$/), 'node', ['scripts/check-component-tests.mjs'], 'a component needs a test (see output)')
  run('route-test', moved(/route\.tsx?$/), 'node', ['scripts/check-route-tests.mjs'], 'a route needs a test (see output)')
  run('ai-routing', source, 'node', ['scripts/check-ai-routing.mjs'], 'AI calls go through the gateway (see output)')
  const locale = f => /\.[cm]?[jt]sx?$/.test(f.path) || /^scripts\/(?:store-locale-allowlist\/|lib\/store-locale\.mjs$)/.test(f.path)
  run('store-money', locale, 'node', ['scripts/check-store-money.mjs'], 'store money follows the store region (see output)')
  run('store-time', locale, 'node', ['scripts/check-store-time.mjs'], 'store times follow the store time zone (see output)')
  run('rtl', f => source(f) || f.path.startsWith('scripts/rtl-allowlist/'), 'node', ['scripts/check-rtl-classes.mjs'], 'a class names left or right (see output)')
  run('cards', f => source(f) || f.path === 'scripts/adjustable-cards-allowlist.txt', 'node', ['scripts/check-adjustable-cards.mjs'], 'a card stands outside an adjustable area (see output)')
  run('i18n', f => source(f) || f.path.startsWith('packages/i18n/'), 'node', ['scripts/i18n-check.mjs'], 'a translation catalog or key is wrong: npm run i18n:check')
  if (fs.existsSync(path.join(ROOT, 'node_modules/.bin/tsx'))) {
    run('cli-manifest', f => ADMIN_ROUTE.test(f.path), 'npm', ['run', '--silent', 'cli:check'], 'run: npm run cli:manifest')
  }
}

secrets()
database()
formatting()
adminScopes()
style()
titles()
graph()
await controls()
existing()
report()

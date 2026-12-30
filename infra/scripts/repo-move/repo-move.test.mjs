// node --test scripts/repo-move/repo-move.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOVES, leftAlone, mapPath, ordered, spread, unmapPath } from './layout.mjs'
import { makeContext } from './paths.mjs'
import { kindOf, rewriteText } from './rewrite.mjs'
import { PATCHES, applyPatches, protectedToken } from './patches.mjs'
import { residuals, summarize } from './check.mjs'
import { EXTENSIONS_FOR, EXTENSIONS_HOME, extensionFile, extensionFiles, missingExtensionFiles } from './database.mjs'

const NEW = [
  'package.json', 'package-lock.json', '.gitignore', 'infra/tsconfig.json', 'infra/tsconfig.services.json',
  'infra/scripts/a.mjs', 'infra/scripts/lib/b.mjs', 'infra/shared/store-core/src/x.ts', 'infra/shared/cli/package.json',
  'admin-service/src/y.ts', 'messaging-service/tsconfig.json', 'infra/deploy/k8s/z.sh', 'infra/deploy/next-app.Dockerfile',
  'infra/docs/x.md', 'infra/docs/CODE_STYLE.md', 'ocr-service/Dockerfile', 'infra/tests/voice-e2e/run.py', 'infra/oss/repos.json',
  'admin-service/database/extensions.sql', 'admin-service/database/tables/x.sql', 'infra/docs/DATABASE.md',
]
// This folder is scripts/repo-move before the move and infra/scripts/repo-move after it.
const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: path.dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' }).trim()
const OLD_LAYOUT = fs.existsSync(path.join(REPO, 'scripts/repo-move/run.mjs'))
const ctx = () => makeContext(NEW)
const rw = (file, text) => rewriteText({ old: unmapPath(file), new: file }, text, ctx()).text

test('every move maps back, and nested moves go first', () => {
  for (const [from, to] of MOVES) {
    assert.equal(mapPath(`${from}/x`), `${to}/x`)
    assert.equal(unmapPath(`${to}/x`), `${from}/x`)
  }
  assert.equal(mapPath('certs/ca.pem'), 'certs/ca.pem')
  const order = ordered().map(m => m[0])
  assert.ok(order.indexOf('ai-platform/deploy') < order.indexOf('ai-platform'))
  assert.ok(order.indexOf('deploy') < order.indexOf('ai-platform/deploy'))
})

test('imports follow both ends of the move', () => {
  assert.equal(rw('infra/scripts/a.mjs', "import x from '../packages/store-core/src/x.ts'\n"), "import x from '../shared/store-core/src/x.ts'\n")
  assert.equal(rw('admin-service/src/y.ts', "import x from '../../packages/store-core/src/x.ts'\n"), "import x from '../../infra/shared/store-core/src/x.ts'\n")
  assert.equal(rw('infra/scripts/lib/b.mjs', "const r = path.resolve(__dirname, '../..')\n"), "const r = path.resolve(__dirname, '../../..')\n")
  assert.equal(rw('infra/tsconfig.json', '{}\n'), '{}\n')
})

test('root paths move, and things that only look like them stay', () => {
  const sh = rw('infra/deploy/k8s/z.sh', 'node scripts/a.mjs\nkubectl rollout restart deploy/coredns\ncd "$(dirname "$0")/../.."\n')
  assert.equal(sh, 'node infra/scripts/a.mjs\nkubectl rollout restart deploy/coredns\ncd "$(dirname "$0")/../../.."\n')
  const code = rw('admin-service/src/y.ts', "expect(text).toMatch(/has its database/)\nconst a = 'scripts/a.mjs'\nconst w = 'tests/api'\n")
  assert.equal(code, "expect(text).toMatch(/has its database/)\nconst a = 'infra/scripts/a.mjs'\nconst w = 'tests/api'\n")
  const fixture = rw('infra/tests/voice-e2e/x.test.mjs', "const f = ['scripts/made-up.mjs', 'oss/admin-service/pr-1']\n")
  assert.equal(fixture, "const f = ['infra/scripts/made-up.mjs', 'oss/admin-service/pr-1']\n")
})

test('folders named alone where a path is meant', () => {
  assert.deepEqual(spread('ai-platform'), ['ai-gateway-service', 'ocr-service', 'translate-service', 'picture-service', 'infra/deploy/ai-platform'])
  const sh = rw('infra/deploy/k8s/z.sh', `[ -z "$(git status --porcelain -- admin-service ai-platform packages deploy vendor)" ]
npm --prefix ai-platform ci
git log -1 -- . ':(exclude)docs' ':(exclude)deploy/k8s'
(cd admin-service && git grep -n x -- src tests)
`)
  assert.equal(sh, `[ -z "$(git status --porcelain -- admin-service ai-gateway-service ocr-service translate-service picture-service infra/shared infra/deploy infra/vendor)" ]
npm --prefix ai-gateway-service ci
git log -1 -- . ':(exclude)infra/docs' ':(exclude)infra/deploy/k8s'
(cd admin-service && git grep -n x -- src tests)
`)
  const code = rw('infra/scripts/a.mjs', "git(['ls-files', ':(glob)packages/*/src/**/*.ts'])\nspawn('npm', ['ci', '--prefix', 'ai-platform'])\n")
  assert.equal(code, "git(['ls-files', ':(glob)infra/shared/*/src/**/*.ts'])\nspawn('npm', ['ci', '--prefix', 'ai-gateway-service'])\n")
  const py = rw('infra/tests/voice-e2e/run.py', 'a = root / "packages" / "store-core" / "src"\nb = HERE / "packages"\n')
  assert.equal(py, 'a = root / "infra" / "shared" / "store-core" / "src"\nb = HERE / "packages"\n')
  const yml = rw('.github/workflows/ci.yml', "pattern='^(LICENSE$|docs/CODE_STYLE\\.md$)'\n")
  assert.equal(yml, "pattern='^(LICENSE$|infra/docs/CODE_STYLE\\.md$)'\n")
})

test('root tools get their config, once, unless the line changed folder', () => {
  const yml = '- run: npx vitest run --project admin\n- run: npx tsc --noEmit\n- run: cd messaging-service && npx tsc --noEmit\n'
  const once = rw('.github/workflows/ci.yml', yml)
  assert.equal(once, '- run: npx vitest run --config infra/vitest.config.ts --project admin\n- run: npx tsc --noEmit -p infra/tsconfig.json\n- run: cd messaging-service && npx tsc --noEmit\n')
  assert.equal(rw('.github/workflows/ci.yml', once), once)
})

test('tsconfig: extends, include and paths from the file, comments from the root', () => {
  const root = rw('infra/tsconfig.json', '// see docs/x.md\n{ "compilerOptions": { "paths": { "@/*": ["./packages/store-core/src/*"] } }, "include": ["**/*.ts"], "exclude": ["node_modules"] }\n')
  assert.equal(root, '// see infra/docs/x.md\n{ "compilerOptions": { "paths": { "@/*": ["./shared/store-core/src/*"] } }, "include": ["../**/*.ts"], "exclude": ["../node_modules"] }\n')
  const svc = rw('messaging-service/tsconfig.json', '{ "extends": "../tsconfig.services.json", "include": ["src/**/*.ts", "../packages/*/src/**/*.ts"] }\n')
  assert.equal(svc, '{ "extends": "../infra/tsconfig.services.json", "include": ["src/**/*.ts", "../infra/shared/*/src/**/*.ts"] }\n')
})

test('lockfile, repo list and package metadata by key', () => {
  const lock = JSON.stringify({ name: 'x', lockfileVersion: 3, requires: true, packages: {
    '': { workspaces: ['packages/*'], dependencies: { xlsx: 'file:vendor/xlsx.tgz' } },
    'node_modules/@jeffi/store-core': { resolved: 'packages/store-core', link: true },
    'packages/store-core': { name: '@jeffi/store-core' },
  } }, null, 2) + '\n'
  const out = JSON.parse(rw('package-lock.json', lock))
  assert.deepEqual(out.packages[''], { workspaces: ['infra/shared/*'], dependencies: { xlsx: 'file:infra/vendor/xlsx.tgz' } })
  assert.equal(out.packages['node_modules/@jeffi/store-core'].resolved, 'infra/shared/store-core')
  assert.ok(out.packages['infra/shared/store-core'])
  const repos = JSON.parse(rw('infra/oss/repos.json', JSON.stringify({ managed: ['docs/CODE_STYLE.md'], repos: [{ name: 'store-core', path: 'packages/store-core', managed: ['oss/'], exclude: ['deploy/'], checks: { pr: [{ run: 'npx tsc --noEmit' }] } }] })))
  assert.deepEqual(repos.managed, ['infra/docs/CODE_STYLE.md'])
  assert.equal(repos.repos[0].path, 'infra/shared/store-core')
  assert.deepEqual([repos.repos[0].managed, repos.repos[0].exclude], [['oss/'], ['deploy/']])
  assert.equal(repos.repos[0].checks.pr[0].run, 'npx tsc --noEmit -p infra/tsconfig.json')
  const pkg = JSON.parse(rw('infra/shared/cli/package.json', '{ "repository": { "directory": "packages/cli" } }'))
  assert.equal(pkg.repository.directory, 'infra/shared/cli')
})

test('a rerun leaves the root tsconfig.json, which only extends infra/tsconfig.json', { skip: OLD_LAYOUT && 'the move has not run' }, () => {
  const c = makeContext([...NEW, 'tsconfig.json'])
  const list = JSON.stringify({ repos: [{ name: 'workspace', path: '', include: ['tsconfig.json', 'tsconfig.services.json'] }] })
  const out = JSON.parse(rewriteText({ old: 'oss/repos.json', new: 'infra/oss/repos.json' }, list, c).text)
  assert.deepEqual(out.repos[0].include, ['tsconfig.json', 'infra/tsconfig.services.json'])
  const shim = fs.readFileSync(path.join(REPO, 'tsconfig.json'), 'utf8')
  assert.equal(rewriteText({ old: 'tsconfig.json', new: 'tsconfig.json' }, shim, c).text, shim)
})

test('ignore files and Dockerfile comments', () => {
  assert.equal(rw('.gitignore', '# see docs/x.md\n/scripts/*\n!/scripts/a.mjs\n'), '# see infra/docs/x.md\n/infra/scripts/*\n!/infra/scripts/a.mjs\n')
  // A whole folder that splits: a line for every part, with the same owners; a second run changes nothing.
  const parts = ['ai-gateway-service', 'ocr-service', 'translate-service', 'picture-service', 'infra/deploy/ai-platform']
  const ign = rw('.dockerignore', 'coverage/\nai-platform/\n')
  assert.equal(ign, `coverage/\n${parts.map(d => `${d}/\n`).join('')}`)
  assert.equal(rw('.dockerignore', ign), ign)
  assert.equal(rw('.github/CODEOWNERS', '/ai-platform/ @a\n/ai-platform/gateway/ @b\n'),
    `${parts.map(d => `/${d}/ @a\n`).join('')}/ai-gateway-service/gateway/ @b\n`)
  const docker = rw('infra/deploy/next-app.Dockerfile', '# imports (../packages/store-core/src/x.ts)\nCOPY packages ./packages\n')
  assert.equal(docker, '# imports (../shared/store-core/src/x.ts)\nCOPY infra/shared ./infra/shared\n')
})

test('the Jeffi-ERP repos keep their own paths', () => {
  assert.ok(protectedToken('oss/workspace/promote.mjs', 'oss/admin-service/'))
  assert.ok(protectedToken('oss/templates/org/CONTRIBUTING.md', 'database/'))
  assert.ok(!protectedToken('oss/templates/repo/.github/CODEOWNERS', 'oss/templates'))
  assert.ok(!protectedToken('scripts/a.mjs', 'oss/'))
  assert.ok(protectedToken('oss/README.md', 'oss/') && !protectedToken('oss/README.md', 'oss/repos.json'))
})

test('a patch applies once: a second run changes nothing and reports nothing', () => {
  for (const p of PATCHES.filter(x => x.find)) {
    const text = `a\n${Array(p.count ?? 1).fill(p.find).join('\n')}\nb\n`
    const once = applyPatches(p.file, text)
    const twice = applyPatches(p.file, once.text)
    assert.equal(twice.text, once.text, p.find)
    assert.deepEqual(twice.missed.filter(m => m.find === p.find), [], p.find)
  }
})

test('the check finds what still names the old layout', () => {
  const files = {
    'infra/deploy/k8s/z.sh': 'node scripts/a.mjs\nnode infra/scripts/a.mjs\nnpm --prefix ai-platform ci\n',
    '.github/workflows/ci.yml': '- run: node scripts/a.mjs\n',
    'infra/docs/x.md': 'Run `node scripts/a.mjs`.\n',
  }
  const found = residuals(Object.keys(files), f => files[f], ctx())
  assert.deepEqual(found.map(r => [r.file, r.line, r.token, r.prose]).sort(), [
    ['.github/workflows/ci.yml', 1, 'scripts/a.mjs', false],
    ['infra/deploy/k8s/z.sh', 1, 'scripts/a.mjs', false],
    ['infra/deploy/k8s/z.sh', 3, 'ai-platform', false],
    ['infra/docs/x.md', 1, 'scripts/a.mjs', true],
  ])
  assert.ok(summarize(found.filter(r => r.prose), []).failed === false)
  assert.ok(summarize(found, []).failed)
})

test('.claude/ is left alone, and nothing else is', () => {
  assert.ok(leftAlone('.claude/plans/structure-refactor.md'))
  for (const f of ['CLAUDE.md', 'infra/docs/x.md', 'admin-service/.claude-notes.md']) assert.ok(!leftAlone(f), f)
})

test("kubectl's deploy/<name> names a Deployment, not the folder", () => {
  const sh = 'kubectl -n jeffi rollout status deploy/$d\nkubectl scale "deploy/${1#*/}" --replicas=0\nbash deploy/k8s/z.sh\n'
  assert.equal(rw('infra/deploy/k8s/z.sh', sh), sh.replace('bash deploy/', 'bash infra/deploy/'))
  const md = 'Roll back: `kubectl rollout undo deploy/<slug>-admin-service`, then run `deploy/k8s/z.sh`.\n'
  assert.equal(rw('infra/docs/x.md', md), md.replace('`deploy/k8s/', '`infra/deploy/k8s/'))
  const kept = 'kubectl rollout status deploy/$d\necho "undo: kubectl rollout undo deploy/<name>"\n'
  assert.deepEqual(residuals(['infra/deploy/k8s/z.sh'], () => kept, ctx()), [])
  // A quote or jeffi- after deploy/ is a Deployment too; a quote before it is a path.
  const quoted = 'kubectl rollout restart deploy/"$DEPLOY"\nkubectl rollout status "deploy/jeffi-stores-$v"\n' +
    "kubectl get deploy/'web' deploy/jeffi-stores-cron-runner\nbash \"deploy/k8s/z.sh\"\n"
  const moved = quoted.replace('"deploy/k8s/', '"infra/deploy/k8s/')
  assert.equal(rw('infra/deploy/k8s/z.sh', quoted), moved)
  assert.deepEqual(residuals(['infra/deploy/k8s/z.sh'], () => moved, ctx()), [])
})

test("a path after cd <folder> && on the line is that folder's", () => {
  const c = () => makeContext([...NEW, 'messaging-service/scripts/seed-catalog.ts'])
  const sh = '(cd messaging-service && node --import tsx scripts/$script)\n(cd messaging-service && make) && node scripts/a.mjs\nnode scripts/a.mjs\n'
  const want = sh.replace(') && node scripts/', ') && node infra/scripts/').replace('\nnode scripts/', '\nnode infra/scripts/')
  const f = 'infra/deploy/test-store/db.sh'
  assert.equal(rewriteText({ old: unmapPath(f), new: f }, sh, c()).text, want)
  assert.deepEqual(residuals([f], () => want, c()), [])
})

test('end to end on a small repository: move, rewrite, check', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-move-'))
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(dir, '.none'), GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, env, encoding: 'utf8' })
  const write = (f, s) => { fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s) }
  write('scripts/a.mjs', "import { x } from '../packages/store-core/src/x.mjs'\nconsole.log(x)\n")
  write('packages/store-core/src/x.mjs', 'export const x = 1\n')
  write('admin-service/run.sh', 'node scripts/a.mjs\n')
  write('ai-platform/paddleocr/Dockerfile', '# Built on the Razer box from ai-platform/ (deploy/overlays/razer/host/ai-gateway-release.sh):\n#   --local dockerfile=paddleocr\nFROM python:3.12\nCOPY paddleocr/requirements.txt ./\n')
  write('graphify-out/graph.json', '{}\n')
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'old')
  const run = cmd => execFileSync(process.execPath, [fileURLToPath(new URL('./run.mjs', import.meta.url)), cmd, '--log', `${dir}.log.json`], { cwd: dir, env, encoding: 'utf8' })
  run('move')
  git('commit', '-q', '-m', 'move')
  assert.ok(fs.existsSync(path.join(dir, 'ocr-service/Dockerfile')))
  assert.ok(!fs.existsSync(path.join(dir, 'graphify-out')))
  assert.match(git('show', '--name-status', '--format=', 'HEAD'), /^R100\tscripts\/a\.mjs\tinfra\/scripts\/a\.mjs$/m)
  run('rewrite')
  assert.equal(fs.readFileSync(path.join(dir, 'infra/scripts/a.mjs'), 'utf8'), "import { x } from '../shared/store-core/src/x.mjs'\nconsole.log(x)\n")
  assert.equal(fs.readFileSync(path.join(dir, 'admin-service/run.sh'), 'utf8'), 'node infra/scripts/a.mjs\n')
  assert.ok(fs.existsSync(path.join(dir, 'ocr-service/CLAUDE.md')))
  assert.match(fs.readFileSync(path.join(dir, 'ocr-service/Dockerfile'), 'utf8'), /dockerfile=\.\nFROM python:3\.12\nCOPY requirements\.txt \.\/\n$/)
  assert.equal(execFileSync(process.execPath, [path.join(dir, 'infra/scripts/a.mjs')], { encoding: 'utf8' }), '1\n')
  run('check')
  git('commit', '-q', '-m', 'paths')
  run('rewrite')
  assert.equal(git('status', '--porcelain'), '')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.rmSync(`${dir}.log.json`, { force: true })
})

test('a folder in brackets is a path, a regex end is not, and an own folder spelled out counts', () => {
  // In our org tests, a path joined onto this repo's root is ours; one inside the throwaway workspace is the org's.
  const promote = "fs.copyFileSync(path.join(ROOT, 'oss/repos.json'), path.join(dir, 'ws/oss/repos.json'))\nsh(ws, 'node', ['oss/promote.mjs'])\n"
  assert.equal(rw('infra/oss/tests/promote.test.mjs', promote),
    "fs.copyFileSync(path.join(ROOT, 'infra/oss/repos.json'), path.join(dir, 'ws/oss/repos.json'))\nsh(ws, 'node', ['oss/promote.mjs'])\n")
  // An escape (\n) starts a line inside a string; a fixture's own relative import names nothing here and stays.
  assert.equal(rw('infra/scripts/check-x.test.mjs', "parse('# h\\n\\nscripts/a.py  # why\\nscripts/b.py\\n')\nconst page = \"import { T } from '../Tiles'\\n\"\n"),
    "parse('# h\\n\\ninfra/scripts/a.py  # why\\ninfra/scripts/b.py\\n')\nconst page = \"import { T } from '../Tiles'\\n\"\n")
  // The file's folder as its URL's pathname.
  const evidence = "const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')\nconst x = path.join(ROOT, 'packages/store-core')\n"
  assert.equal(rw('infra/scripts/evidence.mjs', evidence),
    "const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')\nconst x = path.join(ROOT, 'infra/shared/store-core')\n")
  // A tsconfig path above the root is left to a patch (a rule could not tell it from one it wrote); a second run
  // changes nothing.
  const sweep = '{ "compilerOptions": { "paths": { "x": ["../../node_modules/x.js", "../../../../../node_modules/x.js"] } } }\n'
  const swept = rw('infra/tests/responsive/tsconfig.sweep.json', sweep)
  assert.equal(swept, '{ "compilerOptions": { "paths": { "x": ["../../../node_modules/x.js", "../../../../../node_modules/x.js"] } } }\n')
  assert.equal(rw('infra/tests/responsive/tsconfig.sweep.json', swept), swept)
  const base = '{ "compilerOptions": { "paths": { "y": ["../node_modules/y.js"] } }, "include": ["../admin-service/src"] }\n'
  assert.equal(rw('infra/tsconfig.json', base), base)
  // A folder of the file's own with the same first name: the reading that reaches further wins.
  const own = ['infra/tests/voice-e2e/run.py', 'infra/tests/voice-e2e/tests/t.py', 'infra/tests/voice-e2e/pytest.ini', 'mobile-service/tsconfig.json',
    'mobile-service/vitest.config.ts', 'infra/oss/secret-scan-allow.txt', 'infra/oss/tests/a.test.mjs']
  const c2 = () => makeContext([...NEW, ...own])
  const w2 = (file, text) => rewriteText({ old: unmapPath(file), new: file }, text, c2()).text
  assert.equal(w2('infra/tests/voice-e2e/run.py', '  python tests/voice-e2e/run.py --list\n'), '  python infra/tests/voice-e2e/run.py --list\n')
  assert.equal(w2('mobile-service/vitest.config.ts', "// types from tsconfig.json\n"), "// types from tsconfig.json\n")
  assert.equal(w2('infra/oss/secret-scan-allow.txt', 'Postgres store-core:tests/lib/db.test.ts\n'), 'Postgres store-core:tests/lib/db.test.ts\n')
  const stale = { 'infra/tests/voice-e2e/run.py': '  python tests/voice-e2e/run.py --list\n', 'mobile-service/vitest.config.ts': '// types from tsconfig.json\n' }
  assert.deepEqual(residuals(Object.keys(stale), f => stale[f], c2()).map(r => [r.file, r.token]), [['infra/tests/voice-e2e/run.py', 'tests/voice-e2e/run.py']])
  assert.equal(rw('admin-service/src/y.ts', "glob.sync(['{packages/store-core,controller-service}/src/**/*.ts'])\n"),
    "glob.sync(['{infra/shared/store-core,controller-service}/src/**/*.ts'])\n")
  const unit = () => makeContext([...NEW, 'infra/shared/store-core/tests/lib/jwt.test.ts', 'infra/shared/store-core/tests/lib/auth/b.test.ts'])
  const note = '// Real signing (tests/lib/jwt.test.ts stubs jose; tests/lib/gone.test.ts too).\n'
  assert.equal(rewriteText({ old: 'packages/store-core/tests/lib/auth/b.test.ts', new: 'infra/shared/store-core/tests/lib/auth/b.test.ts' }, note, unit()).text, note)
  const link = rw('infra/docs/x.md', 'In [database/README.md](../database/README.md) and [deploy/k8s/z.sh](../deploy/k8s/z.sh).\n')
  assert.equal(link, 'In [infra/docs/DATABASE.md](DATABASE.md) and [infra/deploy/k8s/z.sh](../deploy/k8s/z.sh).\n')
  const brackets = rw('infra/scripts/a.mjs', 'const m = `Change them there (oss/).`\nexpect(t).toMatch(/read the docs/)\n')
  assert.equal(brackets, 'const m = `Change them there (infra/oss/).`\nexpect(t).toMatch(/read the docs/)\n')
  const up = rw('infra/scripts/a.mjs', "const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')\nconst p = path.join(ROOT, 'packages', 'cli')\n")
  assert.equal(up, "const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')\nconst p = path.join(ROOT, 'infra', 'shared', 'cli')\n")
  const two = rw('infra/scripts/lib/b.mjs', "const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')\n")
  assert.equal(two, "const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')\n")
})

test("paths read from a service's own folder, and globs over files that moved", () => {
  const files = [...NEW, 'infra/shared/store-core/src/lib/pg-cjs.js', 'infra/shared/store-core/assets/fonts/a.ttf', 'infra/vitest.config.ts',
    'infra/vitest.integration.config.ts', 'infra/shared/store-core/tsconfig.typecheck.json', '.github/workflows/ci.yml']
  const c = () => makeContext(files)
  const w = (file, text) => rewriteText({ old: unmapPath(file), new: file }, text, c()).text
  assert.equal(w('infra/shared/store-core/next.base.js', "const PG_CJS = '../packages/store-core/src/lib/pg-cjs.js'\n"),
    "const PG_CJS = '../infra/shared/store-core/src/lib/pg-cjs.js'\n")
  assert.equal(w('infra/shared/i18n/src/pdf-fonts.ts', "const D = ['packages/store-core/assets/fonts', '../packages/store-core/assets/fonts', '../../packages/store-core/assets/fonts']\n"),
    "const D = ['infra/shared/store-core/assets/fonts', '../infra/shared/store-core/assets/fonts', '../../infra/shared/store-core/assets/fonts']\n")
  assert.equal(w('.github/workflows/ci.yml', '  run: npx next lint controller-service --dir ../packages/store-core/src\n'),
    '  run: npx next lint controller-service --dir ../infra/shared/store-core/src\n')
  // When it names something from the file itself, that reading wins.
  assert.equal(w('admin-service/src/y.ts', "const x = '../../packages/store-core/src/x.ts'\n"), "const x = '../../infra/shared/store-core/src/x.ts'\n")
  const inc = '{ "include": ["**/*.ts", "../../vitest*.config.ts", "../../scripts/**/*.ts"] }\n'
  assert.equal(w('infra/shared/store-core/tsconfig.typecheck.json', inc), inc)
  // The repo list's commands run at the root, though the list sits one folder down.
  const list = '{ "repos": [{ "name": "store-core", "path": "packages/store-core", "checks": { "pr": [{ "run": "npx next lint controller-service --dir ../packages/store-core/src" }] } }] }\n'
  assert.equal(w('infra/oss/repos.json', list), list.replace('"packages/', '"infra/shared/').replace('../packages/', '../infra/shared/'))
  const left = { '.github/workflows/ci.yml': 'run: npx next lint controller-service --dir ../packages/store-core/src\n', 'infra/oss/repos.json': list }
  assert.deepEqual(residuals(Object.keys(left), f => left[f], c()).map(r => [r.file, r.rule, r.token]), [
    ['.github/workflows/ci.yml', 'from-service', '../packages/store-core/src'], ['infra/oss/repos.json', 'root', 'packages/store-core'],
    ['infra/oss/repos.json', 'from-service', '../packages/store-core/src']])
})

test("the root database/ goes to its owners; a service's own database/ stays", () => {
  assert.equal(mapPath('database/extensions.sql'), EXTENSIONS_HOME)
  assert.equal(mapPath('database/README.md'), 'infra/docs/DATABASE.md')
  assert.equal(mapPath('database/tables/x.sql'), 'database/tables/x.sql')
  assert.deepEqual(spread('database'), [])
  const doc = rw('infra/docs/x.md', 'See `database/extensions.sql`, `database/README.md` and each `database/tables/`.\n')
  assert.equal(doc, 'See `admin-service/database/extensions.sql`, `infra/docs/DATABASE.md` and each `database/tables/`.\n')
  const sh = rw('infra/deploy/k8s/z.sh', '[ -z "$(git status --porcelain -- admin-service packages database)" ]\ngit diff -- database\n')
  assert.equal(sh, '[ -z "$(git status --porcelain -- admin-service infra/shared)" ]\ngit diff -- database\n')
  const code = rw('infra/scripts/a.mjs', "if (m[2].startsWith('database/')) all()\nconst e = path.join(root, 'database', 'extensions.sql')\n")
  assert.equal(code, "if (m[2].startsWith('database/')) all()\nconst e = path.join(root, 'admin-service', 'database', 'extensions.sql')\n")
  const files = { 'infra/docs/x.md': 'Each service has `database/tables/`, a `database/` and\n`database/extensions.sql`.\n', 'infra/deploy/k8s/z.sh': 'git diff -- database\n' }
  assert.deepEqual(residuals(Object.keys(files), f => files[f], ctx()).map(r => [r.file, r.line, r.token]), [['infra/docs/x.md', 2, 'database/extensions.sql']])
})

test('each folder gets the extensions its SQL needs, cut from the moved file', () => {
  const at = [path.join(REPO, 'database/extensions.sql'), path.join(REPO, EXTENSIONS_HOME)].find(f => fs.existsSync(f))
  const home = fs.readFileSync(at, 'utf8')
  const created = text => [...text.matchAll(/^CREATE EXTENSION IF NOT EXISTS "?([\w-]+)"? WITH SCHEMA public;$/gm)].map(m => m[1])
  assert.deepEqual(created(home), ['pg_trgm', 'uuid-ossp', 'unaccent', 'vector'])
  for (const [file, names] of Object.entries(EXTENSIONS_FOR)) {
    const text = extensionFile(home, names)
    assert.deepEqual(created(text), names, file)
    assert.equal(text.match(/^COMMENT ON EXTENSION /gm).length, names.length, file)
    assert.ok(text.endsWith(';\n') && !text.includes('\n\n\n\n'), file)
  }
  assert.throws(() => extensionFile(home, ['postgis']), /no postgis/)
  const tree = { [EXTENSIONS_HOME]: home, 'storefront-service/database': '', 'document-service/database': '', 'document-service/database/extensions.sql': 'kept' }
  const has = f => f in tree
  assert.deepEqual(Object.keys(extensionFiles(has, f => tree[f])), ['storefront-service/database/extensions.sql'])
  assert.deepEqual(missingExtensionFiles(has).map(m => m.file), ['storefront-service/database/extensions.sql'])
})

test("every patch finds its text in today's files, and the rewrite keeps what it wrote", { skip: !OLD_LAYOUT && 'the move has run' }, () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean)
  const real = makeContext(tracked.map(mapPath))
  for (const file of new Set(PATCHES.map(p => p.file))) {
    const old = unmapPath(file)
    assert.ok(tracked.includes(old), `${file}: no ${old} today`)
    assert.notEqual(kindOf(file), 'none', file)
    const { text, missed } = applyPatches(file, fs.readFileSync(path.join(REPO, old), 'utf8'))
    assert.deepEqual(missed.filter(p => !p.optional).map(p => String(p.find ?? p.re).split('\n')[0]), [], file)
    const out = rewriteText({ old, new: file }, text, real).text
    const skipped = new Set(missed.map(p => p.find))
    for (const p of PATCHES.filter(x => x.file === file && x.find && !skipped.has(x.find))) {
      assert.ok(out.includes(p.replace) && !out.includes(p.find), `${file}: ${p.replace.split('\n').find(Boolean)}`)
    }
  }
  // A ConfigMap key and its subPath stay names (PROTECT); the mount path follows the file.
  const manifest = 'infra/deploy/k8s/platform/46-document-service.yaml'
  const before = applyPatches(manifest, fs.readFileSync(path.join(REPO, unmapPath(manifest)), 'utf8')).text
  const out = rewriteText({ old: unmapPath(manifest), new: manifest }, before, real).text
  assert.match(out, /mountPath: \/app\/infra\/tsconfig\.services\.json, subPath: tsconfig\.services\.json,/)
  assert.match(out, /\n  tsconfig\.services\.json: \|/)
})

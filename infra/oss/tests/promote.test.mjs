// infra/oss/workspace/promote.mjs against throwaway repositories and a stand-in for the GitHub API (no network):
// a later merged contribution joins the open promotion; conflicts, simultaneous runs, merges and closes meanwhile.
//   node --test oss/tests/promote.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const UP = 'AloysJehwin/Jeffi_Stores'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'promote-test-'))
fs.writeFileSync(path.join(tmp, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n')
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' })
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const trySh = (cwd, ...args) => { try { return sh(cwd, ...args) } catch { return null } }
const lines = (name, change = {}) => Array.from({ length: 10 }, (_, i) => change[i + 1] ?? `${name} line ${i + 1}`).join('\n') + '\n'
function commit(dir, files, message, author = 'Alice <alice@example.com>') {
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), body)
  }
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-q', '-m', message, `--author=${author}`)
  return sh(dir, 'rev-parse', 'HEAD')
}

// Jeffi_Stores (bare, plus the API stand-in) and two Jeffi-ERP repos exported from it.
async function world(t) {
  const dir = fs.mkdtempSync(path.join(tmp, 'w-'))
  const seed = path.join(dir, 'seed')
  fs.mkdirSync(seed)
  sh(seed, 'init', '-q')
  commit(seed, { 'admin-service/src/a.ts': lines('a'), 'admin-service/src/b.ts': lines('b'), 'infra/shared/store-core/src/c.ts': lines('c'), 'README.md': 'up\n' }, 'chore: start')
  const bare = path.join(dir, 'up.git')
  sh(dir, 'clone', '-q', '--bare', seed, bare)
  const org = (name, files) => {
    const d = path.join(dir, name)
    fs.mkdirSync(d)
    sh(d, 'init', '-q')
    commit(d, { ...files, LICENSE: 'AGPL\n', '.github/workflows/merge.yml': 'name: x\n' }, 'chore: import\n\nUpstream-Commit: 0')
    return d
  }
  const admin = org('admin-service', { 'src/a.ts': lines('a'), 'src/b.ts': lines('b') })
  const core = org('store-core', { 'src/c.ts': lines('c') })
  fs.mkdirSync(path.join(dir, 'ws/oss'), { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'infra/oss/workspace/promote.mjs'), path.join(dir, 'ws/oss/promote.mjs'))
  fs.copyFileSync(path.join(ROOT, 'infra/oss/repos.json'), path.join(dir, 'ws/oss/repos.json'))
  const api = await fakeGitHub(bare)
  t.after(() => api.close())
  return { dir, bare, admin, core, api, monos: 0 }
}

async function fakeGitHub(bare) {
  const s = { pulls: [], next: 100, reviews: [], dismissed: [], requested: [], comments: [], orgComments: [], orgIssues: [], orgPulls: new Map(), actions: new Map() }
  const tip = ref => trySh(bare, 'rev-parse', '--verify', '--quiet', `refs/heads/${ref}`)
  const view = p => ({
    number: p.number, html_url: `https://github.com/${UP}/pull/${p.number}`, state: p.state, merged: p.merged, title: p.title, body: p.body,
    head: { ref: p.head, sha: p.state === 'open' ? tip(p.head) : p.frozen, repo: { full_name: UP } }, base: { ref: 'main' },
  })
  const commits = sha => sh(bare, 'log', '--reverse', '--format=%H%x1f%P%x1f%an%x1f%B%x1e', `main..${sha}`).split('\x1e').map(e => e.trim()).filter(Boolean).map(e => {
    const [hash, parents, author, message] = e.split('\x1f')
    return { sha: hash, parents: parents.split(' ').filter(Boolean).map(p => ({ sha: p })), commit: { message, author: { name: author } } }
  })
  const routes = [
    ['GET', /^\/repos\/Jeffi-ERP\/([\w.-]+)\/pulls\/(\d+)$/, (m) => {
      const n = Number(m[2])
      // No title: the script falls back to the merged commit's subject.
      return s.orgPulls.get(`${m[1]}#${n}`) ?? { number: n, html_url: `https://github.com/Jeffi-ERP/${m[1]}/pull/${n}`, user: { login: `user${n}` }, body: `Why ${n}` }
    }],
    ['POST', /^\/repos\/Jeffi-ERP\/([\w.-]+)\/issues\/(\d+)\/comments$/, (m, b) => (s.orgComments.push({ repo: m[1], number: Number(m[2]), body: b.body }), {})],
    ['POST', /^\/repos\/Jeffi-ERP\/([\w.-]+)\/issues$/, (m, b) => (s.orgIssues.push({ repo: m[1], ...b }), { html_url: `https://github.com/Jeffi-ERP/${m[1]}/issues/9` })],
    ['GET', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls$/, (m, b, q) => {
      const head = q.get('head')?.split(':')[1]
      return s.pulls.filter(p => (q.get('state') === 'all' || p.state === q.get('state')) && (!head || p.head === head)).map(view)
    }],
    ['POST', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls$/, (m, b) => {
      if (!tip(b.head)) return [422, { message: 'head invalid' }]
      if (s.pulls.some(p => p.state === 'open' && p.head === b.head)) return [422, { message: 'A pull request already exists' }]
      const p = { number: s.next++, state: 'open', merged: false, head: b.head, title: b.title, body: b.body }
      s.pulls.push(p)
      return [201, view(p)]
    }],
    ['GET', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)$/, (m) => view(s.pulls.find(p => p.number === Number(m[1])))],
    ['PATCH', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)$/, (m, b) => {
      const p = s.pulls.find(x => x.number === Number(m[1]))
      if (b.state === 'closed' && p.state === 'open') Object.assign(p, { state: 'closed', frozen: tip(p.head) })
      Object.assign(p, b.title ? { title: b.title } : {}, b.body ? { body: b.body } : {})
      return view(p)
    }],
    ['GET', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)\/commits$/, (m) => {
      const p = view(s.pulls.find(x => x.number === Number(m[1])))
      return p.head.sha ? commits(p.head.sha) : []
    }],
    ['GET', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)\/reviews$/, (m) => s.reviews.filter(r => r.pull === Number(m[1]))],
    ['PUT', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)\/reviews\/(\d+)\/dismissals$/, (m) => {
      const r = s.reviews.find(x => x.id === Number(m[2]))
      r.state = 'DISMISSED'
      s.dismissed.push(r.id)
      return r
    }],
    ['POST', /^\/repos\/AloysJehwin\/Jeffi_Stores\/pulls\/(\d+)\/requested_reviewers$/, (m, b) => (s.requested.push({ pull: Number(m[1]), reviewers: b.reviewers }), {})],
    ['POST', /^\/repos\/AloysJehwin\/Jeffi_Stores\/issues\/(\d+)\/comments$/, (m, b) => (s.comments.push({ pull: Number(m[1]), body: b.body }), {})],
    ['POST', /^\/_test\/(\w+)$/, async (m) => (await s.actions.get(m[1])(), {})],
  ]
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    let text = ''
    for await (const chunk of req) text += chunk
    const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname))
    let [status, data] = route ? [200, await route[2](url.pathname.match(route[1]), text ? JSON.parse(text) : {}, url.searchParams)] : [404, { message: `no route ${req.method} ${url.pathname}` }]
    if (Array.isArray(data) && typeof data[0] === 'number') [status, data] = data
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return Object.assign(s, {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => server.close(),
    open: () => s.pulls.filter(p => p.state === 'open'),
    approve: (pull, login) => s.reviews.push({ id: s.reviews.length + 1, pull, user: { login }, state: 'APPROVED' }),
    // A squash merge of the pull request into main; GitHub deletes the branch unless told to keep it.
    merge(number, { keep = false } = {}) {
      const p = s.pulls.find(x => x.number === number)
      const head = tip(p.head)
      const squash = sh(bare, 'commit-tree', `${head}^{tree}`, '-p', sh(bare, 'rev-parse', 'main'), '-m', p.title)
      sh(bare, 'update-ref', 'refs/heads/main', squash)
      Object.assign(p, { state: 'closed', merged: true, frozen: head })
      if (!keep) sh(bare, 'update-ref', '-d', `refs/heads/${p.head}`)
    },
    commitsOf: number => commits(view(s.pulls.find(x => x.number === number)).head.sha),
  })
}

// One merge pipeline's promotion job: a fresh sparse checkout of main, then the script. `hook` runs once, right after
// the script checks out the branch it builds on (between reading the branch and pushing to it).
function promote(w, { repo = 'admin-service', sha, pr, settle = 0, hook }) {
  const mono = path.join(w.dir, `mono-${++w.monos}`)
  sh(w.dir, 'clone', '-q', '--depth', '1', '--no-checkout', '--branch', 'main', `file://${w.bare}`, mono)
  sh(mono, 'sparse-checkout', 'set', '--cone', repo === 'store-core' ? 'infra/shared/store-core' : repo)
  sh(mono, 'checkout', '-q', 'main')
  if (hook) {
    w.api.actions.set(hook.name, hook.run)
    const file = path.join(mono, '.git/hooks/post-checkout')
    fs.writeFileSync(file, `#!${process.execPath}\nconst fs = require('node:fs')\nif (fs.existsSync('.git/hooked')) process.exit(0)\nfs.writeFileSync('.git/hooked', '')\nfetch('${w.api.url}/_test/${hook.name}', { method: 'POST' }).then(r => process.exit(r.ok ? 0 : 1))\n`)
    fs.chmodSync(file, 0o755)
  }
  const env = { ...process.env, MONO_TOKEN: 'mono', ORG_TOKEN: 'org', GITHUB_API_URL: w.api.url, OSS_PROMOTE_SETTLE_MS: String(settle), OSS_BOT_NAME: 'promote[bot]', OSS_BOT_EMAIL: 'bot@example.com' }
  for (const k of ['GITHUB_STEP_SUMMARY', 'GITHUB_RUN_ID', 'GITHUB_ACTIONS']) delete env[k]
  const src = repo === 'store-core' ? w.core : w.admin
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(w.dir, 'ws/oss/promote.mjs'), '--repo', repo, '--sha', sha, '--src', src, '--mono', mono, '--pr', String(pr)], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { out += d })
    child.on('close', code => resolve({ code, out }))
  })
}

// A promotion a test builds on: a failure shows here, not as a later mismatch.
async function promoted(w, opts) {
  const r = await promote(w, opts)
  assert.equal(r.code, 0, r.out)
  return r
}

// Pushes a commit to a Jeffi_Stores branch from elsewhere: another promotion, or a maintainer's fix.
function pushOutside(w, branch, files, message, author) {
  const work = fs.mkdtempSync(path.join(w.dir, 'outside-'))
  sh(work, 'clone', '-q', `file://${w.bare}`, '.')
  sh(work, 'switch', '-q', branch)
  commit(work, files, message, author)
  sh(work, 'push', '-q', 'origin', branch)
}

const merged = (w, files, message, author) => commit(w.admin, files, message, author)
const contributions = w => w.api.open().map(p => w.api.commitsOf(p.number).filter(c => /OSS-Source:/.test(c.commit.message)).map(c => c.commit.message.split('\n')[0]))

test('the first merged contribution opens a pull request', async t => {
  const w = await world(t)
  const sha = merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two')
  w.api.orgPulls.set('admin-service#1', { number: 1, title: 'fix(orders): keep line two', html_url: 'https://github.com/Jeffi-ERP/admin-service/pull/1', user: { login: 'alice' }, body: 'Line two was lost.' })
  const r = await promote(w, { sha, pr: 1 })
  assert.equal(r.code, 0, r.out)
  const [pull] = w.api.open()
  assert.equal(pull.head, 'oss/admin-service/pr-1')
  assert.equal(pull.title, 'fix(orders): keep line two')
  assert.match(pull.body, /Promoted from \*\*Jeffi-ERP\/admin-service\*\*/)
  assert.match(pull.body, /`alice`/)
  assert.match(pull.body, /Line two was lost\./)
  assert.match(pull.body, new RegExp(`OSS-Source: Jeffi-ERP/admin-service@${sha}`))
  assert.equal(sh(w.bare, 'log', '-1', '--format=%an|%cn', 'oss/admin-service/pr-1'), 'Alice|promote[bot]')
  assert.match(w.api.orgComments[0].body, /^Promoted to Jeffi_Stores: https:\/\/github.com\/AloysJehwin\/Jeffi_Stores\/pull\/100/)
})

test('a later contribution joins the open pull request as its own commit and asks for the review again', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  w.api.approve(100, 'AloysJehwin')
  w.api.approve(100, 'maintainer-1')
  // Builds on the first change (same line): it has to land on the open branch, where line two is already fixed.
  const second = merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed again' }), 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine', 'Bob <bob@example.com>')
  const r = await promote(w, { sha: second, pr: 2 })
  assert.equal(r.code, 0, r.out)
  assert.equal(w.api.pulls.length, 1)
  assert.deepEqual(contributions(w), [['fix(orders): keep line two', 'feat(orders): show line nine']])
  assert.equal(sh(w.bare, 'log', '--format=%an', 'main..oss/admin-service/pr-1'), 'Bob\nAlice')
  const [pull] = w.api.open()
  assert.equal(pull.title, 'feat(orders): keep line two; show line nine')
  assert.match(pull.body, /2 contributions merged in \*\*Jeffi-ERP\/admin-service\*\*/)
  assert.match(pull.body, /\| 1 \| \[fix\(orders\): keep line two\]\(https:\/\/github.com\/Jeffi-ERP\/admin-service\/pull\/1\)/)
  assert.match(pull.body, /\| 2 \| \[feat\(orders\): show line nine\]/)
  assert.equal(pull.body.match(/^OSS-Source: /gm).length, 2)
  assert.deepEqual(w.api.dismissed, [1, 2])
  assert.deepEqual(w.api.requested, [{ pull: 100, reviewers: ['AloysJehwin', 'maintainer-1'] }])
  assert.match(w.api.comments.at(-1).body, /^Added Jeffi-ERP\/admin-service#2 by `user2`: feat\(orders\): show line nine\. Approvals given before it were dismissed/)
  assert.match(w.api.orgComments.at(-1).body, /Added to the open pull request on Jeffi_Stores, .*pull\/100, with 1 earlier contribution/)
  assert.equal(sh(w.bare, 'show', 'oss/admin-service/pr-1:admin-service/src/a.ts').split('\n')[1], 'a two fixed again')
})

test('a contribution that conflicts with the open pull request stays out of it, with an issue and a note', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  pushOutside(w, 'oss/admin-service/pr-1', { 'admin-service/src/a.ts': lines('a', { 2: 'a two fixed', 5: 'five by a maintainer' }) }, 'fix: line five here')
  const before = sh(w.bare, 'rev-parse', 'oss/admin-service/pr-1')
  const r = await promote(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed', 5: 'five from the org' }) }, 'fix(orders): line five'), pr: 4 })
  assert.equal(r.code, 1, r.out)
  assert.equal(sh(w.bare, 'rev-parse', 'oss/admin-service/pr-1'), before)
  assert.equal(w.api.pulls.length, 1)
  const [issue] = w.api.orgIssues
  assert.deepEqual(issue.labels, ['promotion-failed'])
  assert.match(issue.body, /conflicts with the open pull request https:\/\/github.com\/AloysJehwin\/Jeffi_Stores\/pull\/100 \(branch `oss\/admin-service\/pr-1`\)/)
  assert.match(issue.body, /- `admin-service\/src\/a.ts`/)
  assert.match(w.api.comments.at(-1).body, /^Jeffi-ERP\/admin-service#4 was merged in Jeffi-ERP\/admin-service after this pull request opened, but it doesn't apply/)
})

test('a promotion that lands between reading the branch and pushing to it is kept: the push is leased and retried', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  const hook = { name: 'race', run: () => pushOutside(w, 'oss/admin-service/pr-1', { 'admin-service/src/a.ts': lines('a', { 2: 'a two fixed', 3: 'three' }) }, 'fix(orders): line three\n\nOSS-Source: Jeffi-ERP/admin-service@3333') }
  const r = await promote(w, { sha: merged(w, { 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine'), pr: 2, hook })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /oss\/admin-service\/pr-1 moved while this ran: trying again/)
  assert.deepEqual(contributions(w), [['fix(orders): keep line two', 'fix(orders): line three', 'feat(orders): show line nine']])
})

test('two promotions at the same moment end in one pull request', async t => {
  const w = await world(t)
  const one = merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two')
  const two = merged(w, { 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine', 'Bob <bob@example.com>')
  // Both have found no open promotion before either opens one, so each opens its own and the later one folds.
  let arrived = 0
  let release
  const barrier = new Promise(resolve => { release = resolve })
  const wait = () => (++arrived === 2 && release(), barrier)
  const runs = await Promise.all([
    promote(w, { sha: one, pr: 1, settle: 300, hook: { name: 'one', run: wait } }),
    promote(w, { sha: two, pr: 2, settle: 300, hook: { name: 'two', run: wait } }),
  ])
  for (const r of runs) assert.equal(r.code, 0, r.out)
  assert.equal(w.api.pulls.length, 2)
  assert.equal(runs.filter(r => /opened at the same moment: closing/.test(r.out)).length, 1)
  const [closed] = w.api.pulls.filter(x => x.state === 'closed')
  assert.equal(closed.number, 101)
  assert.match(closed.body, /joined https:\/\/github.com\/AloysJehwin\/Jeffi_Stores\/pull\/100 instead/)
  assert.equal(trySh(w.bare, 'rev-parse', '--verify', '--quiet', `refs/heads/${closed.head}`), null)
  assert.deepEqual(contributions(w)[0].sort(), ['feat(orders): show line nine', 'fix(orders): keep line two'])
  assert.match(w.api.open()[0].body, /2 contributions merged/)
})

test('if the open pull request is merged meanwhile, the change opens a new one', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  const hook = { name: 'merge', run: () => w.api.merge(100) }
  const r = await promote(w, { sha: merged(w, { 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine'), pr: 2, hook })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /moved while this ran/)
  assert.equal(w.api.pulls.find(p => p.number === 100).merged, true)
  const [pull] = w.api.open()
  assert.equal(pull.head, 'oss/admin-service/pr-2')
  assert.deepEqual(contributions(w), [['feat(orders): show line nine']])
})

test('if it is merged with its branch kept, or closed, the stray commit is taken back and a new pull request opens', async t => {
  for (const end of ['merged', 'closed']) {
    const w = await world(t)
    await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
    const old = sh(w.bare, 'rev-parse', 'oss/admin-service/pr-1')
    const hook = { name: end, run: () => (end === 'merged' ? w.api.merge(100, { keep: true }) : Object.assign(w.api.pulls[0], { state: 'closed', frozen: old })) }
    const r = await promote(w, { sha: merged(w, { 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine'), pr: 2, hook })
    assert.equal(r.code, 0, `${end}: ${r.out}`)
    assert.match(r.out, new RegExp(`pull/100 was ${end} meanwhile, without this change`), end)
    assert.equal(sh(w.bare, 'rev-parse', 'oss/admin-service/pr-1'), old, end)
    assert.deepEqual(contributions(w), [['feat(orders): show line nine']], end)
    assert.equal(w.api.open()[0].head, 'oss/admin-service/pr-2', end)
  }
})

test('a contribution from another repository gets its own pull request', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  const sha = commit(w.core, { 'src/c.ts': lines('c', { 4: 'c four' }) }, 'fix(cart): line four')
  const r = await promote(w, { repo: 'store-core', sha, pr: 7 })
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(w.api.open().map(p => p.head).sort(), ['oss/admin-service/pr-1', 'oss/store-core/pr-7'])
  assert.deepEqual(contributions(w), [['fix(orders): keep line two'], ['fix(cart): line four']])
  assert.deepEqual(w.api.dismissed, [])
})

test('running the same promotion again adds nothing', async t => {
  const w = await world(t)
  await promoted(w, { sha: merged(w, { 'src/a.ts': lines('a', { 2: 'a two fixed' }) }, 'fix(orders): keep line two'), pr: 1 })
  const second = merged(w, { 'src/b.ts': lines('b', { 9: 'b nine' }) }, 'feat(orders): show line nine')
  await promoted(w, { sha: second, pr: 2 })
  const r = await promote(w, { sha: second, pr: 2 })
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /Nothing to promote: the open pull request .*pull\/100 already has this change/)
  assert.equal(contributions(w)[0].length, 2)
})

#!/usr/bin/env node
// Turns a commit merged into a Jeffi ERP repo into a pull request on Jeffi_Stores. Runs in the merge pipeline's
// approval job, after a maintainer approves. Managed from Jeffi_Stores (infra/oss/workspace/).
//
//   node oss/promote.mjs --repo <name> --sha <merged sha> --src <org checkout, depth 2> --mono <Jeffi_Stores checkout> [--pr <n>]
//
// Env: MONO_TOKEN (app token for Jeffi_Stores), ORG_TOKEN (this repo's GITHUB_TOKEN), OSS_BOT_NAME / OSS_BOT_EMAIL.
// The change is the merged commit's diff, minus managed files, applied 3-way. While an earlier promotion from the
// same repo is open on Jeffi_Stores, the change joins it as one more commit (author kept) and its approvals are asked
// for again; otherwise it opens a pull request on branch oss/<repo>/pr-<n>. Every push is leased, so promotions
// running at the same moment can't overwrite each other: the later of two new pull requests folds into the earlier.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'repos.json'), 'utf8'))
const CONVENTIONAL = /^(feat|fix|perf|refactor|revert|docs|test|ci|build|chore)(?:\(([a-z0-9._/,+ -]+)\))?(!)?: (.+)/
const TYPES = ['feat', 'fix', 'perf', 'refactor', 'revert', 'docs', 'test', 'ci', 'build', 'chore']
const API = process.env.GITHUB_API_URL || 'https://api.github.com'
// How long a new pull request waits before looking for an earlier one opened at the same moment.
const SETTLE_MS = Number(process.env.OSS_PROMOTE_SETTLE_MS ?? 3000)

const opts = {}
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i += 2) opts[argv[i].replace(/^--/, '')] = argv[i + 1]
for (const k of ['repo', 'sha', 'src', 'mono']) if (!opts[k]) throw new Error(`--${k} is required`)
const repo = manifest.repos.find(r => r.name === opts.repo)
if (!repo) throw new Error(`no repo named ${opts.repo} in repos.json`)
const src = path.resolve(opts.src)
const mono = path.resolve(opts.mono)
const sha = opts.sha
const sha7 = sha.slice(0, 7)
const prNumber = opts.pr ? Number(opts.pr) : null
const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null
const { MONO_TOKEN, ORG_TOKEN } = process.env
const upstream = manifest.upstream.repo
const base = manifest.promote.base
const orgRepo = `${manifest.org}/${repo.name}`
const prefix = `oss/${repo.name}/`
const label = prNumber ? `${orgRepo}#${prNumber}` : `${orgRepo}@${sha7}`

const git = (cwd, args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'] })
const tryGit = (cwd, args, input) => { try { return git(cwd, args, input) } catch { return null } }
const literal = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, env: { ...process.env, GIT_LITERAL_PATHSPECS: '1' } })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const headers = token => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'jeffi-erp-promote' })
async function api(token, method, url, body) {
  const res = await fetch(`${API}${url}`, { method, headers: headers(token), body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) throw Object.assign(new Error(`${method} ${url}: ${res.status} ${data?.message ?? text}`), { status: res.status, data })
  return data
}
async function list(token, url) {
  const items = []
  for (let next = `${API}${url}`, page = 0; next && page < 10; page++) {
    const res = await fetch(next, { headers: headers(token) })
    if (!res.ok) throw new Error(`GET ${url}: ${res.status} ${await res.text()}`)
    items.push(...await res.json())
    next = res.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null
  }
  return items
}
const quietly = (what, promise) => promise.catch(e => console.log(`couldn't ${what}: ${e.message}`))

function summary(md) {
  console.log(md)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`)
}
const orgComment = body => (prNumber && ORG_TOKEN ? quietly(`comment on #${prNumber}`, api(ORG_TOKEN, 'POST', `/repos/${orgRepo}/issues/${prNumber}/comments`, { body })) : null)

// ── The change ───────────────────────────────────────────────────────────────────────────────

const managed = [...manifest.managed, ...(repo.managed ?? [])]
const parent = git(src, ['rev-parse', `${sha}^1`]).trim()
const notManaged = ['--', '.', ...managed.map(m => `:(exclude)${m.replace(/\/$/, '')}`)]
const monoPath = f => (repo.path ? `${repo.path}/${f}` : f)
const raw = git(src, ['diff', '--raw', '-z', '--no-renames', '--full-index', '--no-abbrev', parent, sha, ...notManaged]).split('\0')
const entries = []
for (let i = 0; i + 1 < raw.length; i += 2) {
  const m = raw[i].match(/^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) ([A-Z])/)
  if (m) entries.push({ dstMode: m[2], dst: m[4], status: m[5], path: raw[i + 1] })
}
if (!entries.length) {
  summary(`Nothing to promote: ${sha7} only changes managed files.`)
  process.exit(0)
}

const orgPull = prNumber && ORG_TOKEN ? await api(ORG_TOKEN, 'GET', `/repos/${orgRepo}/pulls/${prNumber}`) : null
const scope = repo.name.replace(/-service$/, '')
const conventional = s => (CONVENTIONAL.test(s) ? s : `chore(${scope}): ${s.charAt(0).toLowerCase()}${s.slice(1)}`)
const title = conventional((orgPull?.title ?? git(src, ['log', '-1', '--format=%s', sha]).trim()).replace(/\s*\(#\d+\)$/, ''))
const prUrl = orgPull?.html_url ?? null
const ownBranch = `${prefix}${prNumber ? `pr-${prNumber}` : sha7}`
const [authorName, authorEmail, authorDate] = git(src, ['log', '-1', '--format=%an%x00%ae%x00%aI', sha]).trim().split('\0')
const message = [
  title, '',
  `Promoted from ${orgRepo}${prNumber ? `#${prNumber}` : ''}, merged there as ${sha7}.`, '',
  `OSS-Source: ${orgRepo}@${sha}`,
  ...(prUrl ? [`OSS-PR: ${prUrl}`] : []),
  ...(run ? [`OSS-Run: ${run}`] : []),
].join('\n')

// Puts the change on top of `start` as branch `branch`: applied (a new commit), already (nothing new) or conflict.
function applyOn(start, branch) {
  git(mono, ['reset', '--quiet', '--hard'])
  git(mono, ['switch', '--quiet', '-C', branch, start])
  // Files the base already has in their new state (or already lacks) are left out, so a revert or a change that
  // also landed upstream doesn't read as a conflict.
  const have = new Map()
  for (const line of literal(mono, ['ls-tree', '-r', '-z', '--full-tree', 'HEAD', '--', ...entries.map(e => monoPath(e.path))]).split('\0').filter(Boolean)) {
    const [meta, p] = line.split('\t')
    const [mode, , oid] = meta.split(' ')
    have.set(p, { mode, oid })
  }
  const changed = entries.filter(e => {
    const h = have.get(monoPath(e.path))
    return e.status === 'D' ? !!h : !h || h.oid !== e.dst || h.mode !== e.dstMode
  }).map(e => e.path)
  if (!changed.length) return { state: 'already' }
  const patch = literal(src, ['diff', '--binary', '--full-index', '--no-renames', parent, sha, '--', ...changed])
  // The 3-way apply needs each file's pre-image, which the base may lack (an earlier org change not promoted yet).
  for (const m of patch.matchAll(/^index ([0-9a-f]{40})\.\.[0-9a-f]{40}/gm)) {
    if (/^0+$/.test(m[1]) || tryGit(mono, ['cat-file', '-e', m[1]]) !== null) continue
    execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: mono, input: execFileSync('git', ['cat-file', 'blob', m[1]], { cwd: src, maxBuffer: 1 << 30 }) })
  }
  const patchFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'promote-')), 'change.patch')
  fs.writeFileSync(patchFile, patch)
  try {
    git(mono, ['apply', '--3way', '--index', '--whitespace=nowarn', ...(repo.path ? [`--directory=${repo.path}`] : []), patchFile])
  } catch (e) {
    const files = (tryGit(mono, ['diff', '--name-only', '--diff-filter=U']) ?? '').split('\n').filter(Boolean)
    return { state: 'conflict', files, detail: (e.stderr || e.message).toString().trim().split('\n').slice(0, 30).join('\n') }
  }
  if (tryGit(mono, ['diff', '--cached', '--quiet']) !== null) return { state: 'already' }
  execFileSync('git', ['commit', '--quiet', '-F', '-'], {
    cwd: mono, input: message,
    env: {
      ...process.env, GIT_AUTHOR_NAME: authorName, GIT_AUTHOR_EMAIL: authorEmail, GIT_AUTHOR_DATE: authorDate,
      GIT_COMMITTER_NAME: process.env.OSS_BOT_NAME || 'jeffi-erp-promote', GIT_COMMITTER_EMAIL: process.env.OSS_BOT_EMAIL || 'promote@users.noreply.github.com',
    },
  })
  return { state: 'applied', commit: git(mono, ['rev-parse', 'HEAD']).trim(), files: changed }
}

// ── Branches and pull requests on Jeffi_Stores ───────────────────────────────────────────────

const remoteTip = branch => git(mono, ['ls-remote', 'origin', `refs/heads/${branch}`]).split(/\s/)[0] || null
function fetchTip(branch) {
  if (tryGit(mono, ['fetch', '--quiet', '--no-tags', '--depth=1', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`]) === null) return null
  return git(mono, ['rev-parse', `refs/remotes/origin/${branch}`]).trim()
}
// Leased: false when the branch is no longer at `expect` ('' = must not exist yet).
function push(branch, expect, what = 'HEAD') {
  const res = spawnSync('git', ['push', '--quiet', `--force-with-lease=refs/heads/${branch}:${expect}`, 'origin', `${what}:refs/heads/${branch}`], { cwd: mono, encoding: 'utf8' })
  if (res.status === 0) return true
  // The lease failed here (stale info), or the branch moved between the handshake and the update (the server's lock).
  if (/stale info|cannot lock ref|failed to update ref|incorrect old value/.test(res.stderr)) return false
  throw new Error(`git push ${branch}: ${res.stderr.trim()}`)
}
// Clean-up pushes: a failure only leaves a branch nobody uses.
function tidy(branch, expect, what) {
  try { push(branch, expect, what) } catch (e) { console.log(`couldn't tidy ${branch}: ${e.message}`) }
}

// Open promotions from this repo, oldest first: the one a new change joins.
async function openPromotions() {
  const pulls = await list(MONO_TOKEN, `/repos/${upstream}/pulls?state=open&base=${base}&sort=created&direction=asc&per_page=100`)
  return pulls.filter(p => p.head?.ref?.startsWith(prefix) && p.head?.repo?.full_name?.toLowerCase() === upstream.toLowerCase())
    .sort((a, b) => a.number - b.number)
}

async function openPull(branch) {
  try {
    return await api(MONO_TOKEN, 'POST', `/repos/${upstream}/pulls`, { title, head: branch, base, body: `${label}: ${title}\n\nOSS-Source: ${orgRepo}@${sha}` })
  } catch (e) {
    if (e.status !== 422) throw e
    const [open] = await list(MONO_TOKEN, `/repos/${upstream}/pulls?state=open&head=${upstream.split('/')[0]}:${encodeURIComponent(branch)}`)
    if (!open) throw e
    return open
  }
}

// Title and description from the branch's commits, so they list every contribution however many joined.
async function describe(number) {
  const items = []
  let others = 0
  const commits = await list(MONO_TOKEN, `/repos/${upstream}/pulls/${number}/commits?per_page=100`)
  for (const c of commits) {
    const text = c.commit.message
    const source = text.match(/^OSS-Source: (\S+)$/m)?.[1]
    if (!source) { if ((c.parents ?? []).length < 2) others++; continue }
    items.push({ subject: text.split('\n')[0], source, link: text.match(/^OSS-PR: (\S+)$/m)?.[1], pipeline: text.match(/^OSS-Run: (\S+)$/m)?.[1], author: c.commit.author?.name })
  }
  for (const item of items) {
    const n = item.link?.match(/\/pull\/(\d+)$/)?.[1]
    if (!n || !ORG_TOKEN) continue
    const pull = await api(ORG_TOKEN, 'GET', `/repos/${orgRepo}/pulls/${n}`).catch(() => null)
    Object.assign(item, { number: Number(n), login: pull?.user?.login, description: pull?.body?.trim() })
  }
  return { title: combinedTitle(items.map(i => i.subject)), body: renderBody(items, others), count: items.length, head: commits.at(-1)?.sha }
}

function combinedTitle(subjects) {
  if (subjects.length < 2) return subjects[0] ?? title
  const parts = subjects.map(s => s.match(CONVENTIONAL) ?? [s, 'chore', scope, '', s])
  const type = TYPES.find(t => parts.some(p => p[1] === t))
  const scopes = [...new Set(parts.map(p => p[2] ?? scope))]
  const head = `${type}(${scopes.length === 1 ? scopes[0] : scope})${parts.some(p => p[3]) ? '!' : ''}: `
  const shown = []
  for (const p of parts) {
    const rest = parts.length - shown.length - 1
    if (shown.length && `${head}${[...shown, p[4]].join('; ')}${rest ? ` (+${rest} more)` : ''}`.length > 200) break
    shown.push(p[4])
  }
  return `${head}${shown.join('; ')}${shown.length < parts.length ? ` (+${parts.length - shown.length} more)` : ''}`
}

function renderBody(items, others) {
  const each = items.length > 1 ? 2500 : 6000
  const rows = items.map((i, n) => {
    const at = i.source.split('@')[1] ?? ''
    const what = i.link ? `[${i.subject}](${i.link})` : i.subject
    return `| ${n + 1} | ${what} | ${i.login ? `\`${i.login}\`` : i.author ?? ''} | [\`${at.slice(0, 7)}\`](https://github.com/${orgRepo}/commit/${at}) | ${i.pipeline ? `[run](${i.pipeline})` : ''} |`
  })
  const details = items.filter(i => i.description).map(i => [
    `<details><summary>${i.number ? `#${i.number}` : i.subject}: original description</summary>`, '', i.description.slice(0, each), '', '</details>', '',
  ].join('\n'))
  const body = [
    items.length > 1
      ? `${items.length} contributions merged in **${orgRepo}**, one commit each with its author.`
      : `Promoted from **${orgRepo}**.`,
    'Each passed that repo\'s pipeline (pre-build, build) before its promotion was approved.', '',
    '| | Contribution | By | Merged there | Pipeline |', '|---|---|---|---|---|', ...rows, '',
    ...(others ? [`Also on this branch: ${others} commit(s) made here, not in ${orgRepo}.`, ''] : []),
    `A change merged in ${orgRepo} while this is open joins it as one more commit, and the review is asked for again.`, '',
    ...details,
    ...items.map(i => `OSS-Source: ${i.source}`),
  ].join('\n')
  return body.length > 60000 ? `${body.slice(0, 60000)}\n\n(cut to fit)` : body
}

// A joined change needs its own review: approvals given before it no longer count, and those reviewers are asked again.
async function askReviewAgain(number) {
  const latest = new Map()
  for (const r of await list(MONO_TOKEN, `/repos/${upstream}/pulls/${number}/reviews?per_page=100`)) if (r.user) latest.set(r.user.login, r)
  const approved = [...latest.values()].filter(r => r.state === 'APPROVED')
  for (const r of approved) {
    await quietly(`dismiss ${r.user.login}'s approval`, api(MONO_TOKEN, 'PUT', `/repos/${upstream}/pulls/${number}/reviews/${r.id}/dismissals`, { message: `${label} was added after this approval.`, event: 'DISMISS' }))
  }
  const reviewers = [...new Set([...approved.map(r => r.user.login), manifest.owner])]
  await quietly('ask for a review', api(MONO_TOKEN, 'POST', `/repos/${upstream}/pulls/${number}/requested_reviewers`, { reviewers }))
  return approved.length
}

// ── Promote ──────────────────────────────────────────────────────────────────────────────────

const original = git(mono, ['rev-parse', 'HEAD']).trim()

async function conflict(step, open) {
  const where = open ? `the open pull request ${open.html_url} (branch \`${open.head.ref}\`)` : `\`${base}\` of ${upstream}`
  const fix = open
    ? `To bring it in: apply ${sha7} on \`${open.head.ref}\` by hand and push it there, or merge or close ${open.html_url} first and re-run this job${run ? ` (${run})` : ''}, which then opens a new pull request.`
    : `A maintainer resolves this in ${upstream} by hand${run ? `, or re-runs the promotion once the base has the earlier change: ${run}` : ''}.`
  const files = step.files.length ? `\nConflicting files:\n${step.files.map(f => `- \`${f}\``).join('\n')}` : ''
  const issue = ORG_TOKEN ? await quietly('open an issue', api(ORG_TOKEN, 'POST', `/repos/${orgRepo}/issues`, {
    title: `Promotion of ${prNumber ? `#${prNumber}` : sha7} doesn't apply to Jeffi_Stores`,
    body: [`The merged change ${sha7}${prUrl ? ` (${prUrl})` : ''} conflicts with ${where}, so it wasn't promoted.`, files, `\n\`\`\`\n${step.detail}\n\`\`\``, `\n${fix}`].join('\n'),
    labels: ['promotion-failed'],
  })) : null
  if (open) {
    await quietly(`comment on ${open.html_url}`, api(MONO_TOKEN, 'POST', `/repos/${upstream}/issues/${open.number}/comments`, {
      body: `${label} was merged in ${orgRepo} after this pull request opened, but it doesn't apply on this branch, so it isn't here yet${issue?.html_url ? `: ${issue.html_url}` : ''}.`,
    }))
  }
  summary(`Promotion failed: the change doesn't apply to ${where}.\n\n${step.files.map(f => `- ${f}`).join('\n')}\n\n\`\`\`\n${step.detail}\n\`\`\``)
  process.exit(1)
}

async function alreadyThere(open) {
  const where = open ? `the open pull request ${open.html_url}` : `${upstream} ${base}`
  summary(`Nothing to promote: ${where} already has this change (${sha7}).`)
  await orgComment(`Not promoted: ${where} already has this change.`)
  process.exit(0)
}

if (!MONO_TOKEN) {
  const step = applyOn(original, ownBranch)
  summary(step.state === 'applied' ? `No MONO_TOKEN: committed ${step.commit.slice(0, 7)} on ${ownBranch} here; would push it and open "${title}" on ${upstream}, or add it to an open promotion of ${orgRepo}.` : `No MONO_TOKEN: ${step.state}.`)
  process.exit(step.state === 'conflict' ? 1 : 0)
}

let done = null
for (let attempt = 1; attempt <= 6 && !done; attempt++) {
  const [open] = await openPromotions()
  const start = open ? fetchTip(open.head.ref) : original
  if (!start) { console.log(`${open.head.ref} is gone (merged a moment ago): looking again.`); continue }
  const branch = open ? open.head.ref : ownBranch
  const step = applyOn(start, branch)
  if (step.state === 'conflict') await conflict(step, open)
  if (step.state === 'already') await alreadyThere(open)
  // A branch of this name without an open pull request is left from an earlier try of this same change.
  if (!push(branch, open ? start : remoteTip(branch) ?? '')) { console.log(`${branch} moved while this ran: trying again.`); continue }
  if (open) {
    const now = await api(MONO_TOKEN, 'GET', `/repos/${upstream}/pulls/${open.number}`)
    if (now.state === 'open' || (now.merged && now.head.sha === step.commit)) done = { pull: now, joined: true, step }
    else {
      console.log(`${open.html_url} was ${now.merged ? 'merged' : 'closed'} meanwhile, without this change: ${branch} put back, opening a new pull request.`)
      tidy(branch, step.commit, start)
    }
    continue
  }
  const created = await openPull(branch)
  await sleep(SETTLE_MS)
  const [first] = await openPromotions()
  if (first && first.number < created.number) {
    // Another promotion of this repo opened first, at the same moment: this change joins it.
    console.log(`${first.html_url} opened at the same moment: closing ${created.html_url} and joining it.`)
    await api(MONO_TOKEN, 'PATCH', `/repos/${upstream}/pulls/${created.number}`, { state: 'closed', body: `${label}: joined ${first.html_url} instead.` })
    tidy(branch, step.commit, '')
    continue
  }
  done = { pull: created, joined: false, step }
}
if (!done) {
  summary(`Promotion of ${sha7} gave up: the branches on ${upstream} kept moving. Re-run this job.`)
  process.exit(1)
}

const { pull, joined, step } = done
let described = null
if (pull.state === 'open') {
  // A promotion that joins at the same moment may land between reading the commits and writing them down.
  for (let i = 0; i < 3; i++) {
    described = await describe(pull.number)
    await api(MONO_TOKEN, 'PATCH', `/repos/${upstream}/pulls/${pull.number}`, { title: described.title, body: described.body })
    if ((await api(MONO_TOKEN, 'GET', `/repos/${upstream}/pulls/${pull.number}`)).head.sha === described.head) break
  }
}
if (joined && pull.state === 'open') {
  const dismissed = await askReviewAgain(pull.number)
  await quietly(`comment on ${pull.html_url}`, api(MONO_TOKEN, 'POST', `/repos/${upstream}/issues/${pull.number}/comments`, {
    body: `Added ${label}${orgPull?.user ? ` by \`${orgPull.user.login}\`` : ''}: ${title}.${dismissed ? ' Approvals given before it were dismissed;' : ''} the review is asked for again and the checks run on the new commit.`,
  }))
}
const others = (described?.count ?? 1) - 1
summary(`${joined ? 'Added' : 'Promoted'} ${sha7} (${step.files.length} file(s)) ${joined ? 'to' : 'as'} ${pull.html_url}${others > 0 ? `, with ${others} earlier contribution(s) from ${orgRepo}` : ''}.`)
await orgComment(pull.merged
  ? `Merged into Jeffi_Stores with ${pull.html_url}. It ships with a later Jeffi_Stores release, and the export then brings it back here.`
  : `${joined ? `Added to the open pull request on Jeffi_Stores, ${pull.html_url}, with ${others} earlier contribution(s) from this repo` : `Promoted to Jeffi_Stores: ${pull.html_url}`}. It ships with a later Jeffi_Stores release, and the export then brings it back here.`)

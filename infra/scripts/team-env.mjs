#!/usr/bin/env node
// Development credentials from the controller, put into one command's environment: nothing is written to the repo or
// a .env file, and no value is printed. The sign-in token lives in the OS keychain. infra/docs/TEAM_DEV_CREDENTIALS.md.
//
//   node infra/scripts/team-env.mjs login
//   node infra/scripts/team-env.mjs run [--set messaging] -- <command>
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SERVICE = 'jeffi-team-env'
const SIGN_IN = 'node infra/scripts/team-env.mjs login'

// Mirrors DEV_SETS in controller-service/src/lib/team-access/dev-credentials/sets.ts.
export const SETS = {
  app: 'jeffi/local',
  messaging: 'jeffi/messaging/local',
  documents: 'jeffi/documents/local',
  'public-api': 'jeffi/public-api/local',
  mobile: 'jeffi/mobile/local',
}

// certificate.<root> serves the terminal API: it asks for no client certificate.
const LIVE = { api: 'https://certificate.jeffistores.in', web: 'https://controller.jeffistores.in' }
// Through the dev router: the controller's own port serves no page assets.
const LOCAL = { api: 'http://certificate.localhost:3000', web: 'http://controller.localhost:3000' }

// Never taken from a bundle: they change what runs, or the mode the command runs in.
const NEVER = /^(PATH|HOME|SHELL|USER|IFS|ENV|BASH_ENV|PROMPT_COMMAND|NODE_ENV|SM_ENV|NODE_OPTIONS|NODE_PATH|LD_.*|DYLD_.*|JEFFI_TEAM_ENV.*)$/
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const ENV_DIRS = ['', 'controller-service', 'storefront-service', 'admin-service', 'business-service', 'showcase-service', 'messaging-service', 'document-service', 'public-api-service', 'mobile-service']

const HELP = `Development credentials from the Jeffi controller. Values stay in memory; only names and counts are shown.

  login                     sign this terminal in (approve it in the controller)
  run -- <command>          start the command with your role's credentials in its environment
  status                    who this terminal is signed in as
  logout                    sign this terminal out
  clean [--yes]             list (or delete) .env.local files the old loader wrote

  --set <name>              ${Object.keys(SETS).join(', ')} (default app; repeat or comma-separate)
  --from controller|aws     aws reads the secret with your own AWS sign-in (or TEAM_ENV_FROM)
  --local                   use the controller running on this machine
  --api <url> --web <url>   another controller (or TEAM_ENV_API, TEAM_ENV_WEB)
  --names                   also print the credential names
  --no-browser              don't open the approval page
`

export class Fail extends Error {}
const say = (m) => process.stderr.write(`[team-env] ${m}\n`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function parseArgs(argv, env = process.env) {
  const [command = 'help', ...rest] = argv
  const flags = { sets: [], from: env.TEAM_ENV_FROM || 'controller' }
  let cmd = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (a === '--') {
      cmd = rest.slice(i + 1)
      break
    }
    if (a === '--local') flags.local = true
    else if (a === '--yes') flags.yes = true
    else if (a === '--names') flags.names = true
    else if (a === '--no-browser') flags.noBrowser = true
    else if (['--set', '--from', '--api', '--web'].includes(a)) {
      const v = rest[++i]
      if (!v) throw new Fail(`${a} needs a value.`)
      if (a === '--set') flags.sets.push(...v.split(','))
      else flags[a.slice(2)] = v
    } else throw new Fail(`Unknown option ${a}. The command to run goes after --.`)
  }
  flags.sets = [...new Set(flags.sets.filter(Boolean))]
  if (!flags.sets.length) flags.sets = ['app']
  const bad = flags.sets.find((s) => !Object.hasOwn(SETS, s))
  if (bad) throw new Fail(`Unknown set "${bad}". Sets are: ${Object.keys(SETS).join(', ')}.`)
  if (!['controller', 'aws'].includes(flags.from)) throw new Fail('--from is controller or aws.')
  return { command, flags, cmd }
}

const loopback = (h) => h === 'localhost' || h.endsWith('.localhost') || h === '127.0.0.1' || h === '[::1]'

export function origins(flags, env = process.env) {
  const base = flags.local ? LOCAL : LIVE
  const pick = (v) => {
    const u = new URL(v)
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback(u.hostname))) throw new Fail(`${u.origin} is not https.`)
    return u.origin
  }
  return { api: pick(flags.api || env.TEAM_ENV_API || base.api), web: pick(flags.web || env.TEAM_ENV_WEB || base.web) }
}

/** What the controller verifies (devices.ts signingString). */
export const signingString = (method, path, timestamp, body) => `${method}\n${path}\n${timestamp}\n${crypto.createHash('sha256').update(body).digest('hex')}`

/** One JSON POST, signed with the terminal's key when given. No redirects are followed. */
export function request(api, path, { body = {}, key, token, timeoutMs = 20_000 } = {}) {
  const url = new URL(path, api)
  const raw = JSON.stringify(body)
  const headers = { host: url.host, 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), 'user-agent': 'jeffi-team-env' }
  if (key) {
    const timestamp = String(Date.now())
    headers['x-jeffi-timestamp'] = timestamp
    headers['x-jeffi-signature'] = crypto.sign(null, Buffer.from(signingString('POST', url.pathname, timestamp, raw)), key).toString('base64')
  }
  if (token) headers.authorization = `Bearer ${token}`
  // Not every resolver knows *.localhost; the Host header still picks the app.
  const hostname = url.hostname.endsWith('.localhost') ? '127.0.0.1' : url.hostname.replace(/^\[|\]$/g, '')
  const lib = url.protocol === 'https:' ? https : http
  return new Promise((done, fail) => {
    const broken = (e) => fail(new Fail(`Could not reach ${url.origin} (${e.code || e.name}).`))
    const req = lib.request(
      { protocol: url.protocol, hostname, port: url.port || (url.protocol === 'https:' ? 443 : 80), path: url.pathname, method: 'POST', headers, signal: AbortSignal.timeout(timeoutMs) },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('error', broken)
        res.on('end', () => {
          let data = null
          try {
            data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
          } catch {}
          done({ status: res.statusCode, data })
        })
      }
    )
    req.on('error', broken)
    req.end(raw)
  })
}

// Never the response body: a bundle holds values. The controller's error strings do not.
function refusal(r) {
  const hint = r.status === 503 ? ' To use your own AWS sign-in instead: TEAM_ENV_FROM=aws' : ''
  return new Fail(`${r.data?.error || `The controller answered ${r.status}.`}${hint}`)
}

/** The OS secret store, or null where there is none. */
export function keychain(platform = process.platform, run = spawnSync) {
  const sh = (cmd, args, input) => run(cmd, args, { input, encoding: 'utf8', timeout: 60_000 })
  const out = (r) => (r.status === 0 && r.stdout ? r.stdout.trim() : null)
  if (platform === 'darwin') {
    return {
      read: (account) => out(sh('security', ['find-generic-password', '-s', SERVICE, '-a', account, '-w'])),
      // The command goes in on stdin, so the token is never in a process's arguments.
      write: (account, value) => sh('security', ['-i'], `add-generic-password -U -s ${SERVICE} -a ${account} -w ${value}\n`).status === 0,
      remove: (account) => sh('security', ['delete-generic-password', '-s', SERVICE, '-a', account]),
    }
  }
  if (platform === 'linux') {
    const at = (account) => ['service', SERVICE, 'account', account]
    return {
      read: (account) => out(sh('secret-tool', ['lookup', ...at(account)])),
      write: (account, value) => sh('secret-tool', ['store', '--label=Jeffi team dev token', ...at(account)], value).status === 0,
      remove: (account) => sh('secret-tool', ['clear', ...at(account)]),
    }
  }
  return null
}

/** This terminal's sign-in for one controller: { token, privateKey, expiresAt, maxExpiresAt, email }. */
export function tokenStore(api, chain = keychain()) {
  return {
    load() {
      try {
        const raw = chain?.read(api)
        return raw ? JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) : null
      } catch {
        return null
      }
    },
    /** False when it could not be kept: the sign-in then lasts as long as this process. */
    save(entry) {
      if (!chain) return false
      const value = Buffer.from(JSON.stringify(entry)).toString('base64')
      return chain.write(api, value) && chain.read(api) === value
    },
    drop() {
      chain?.remove(api)
    },
  }
}

const signed = (ctx, entry, path, body, timeoutMs) =>
  request(ctx.api, path, { body, token: entry.token, timeoutMs, key: crypto.createPrivateKey({ key: Buffer.from(entry.privateKey, 'base64'), format: 'der', type: 'pkcs8' }) })

function openBrowser(url) {
  try {
    const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore', detached: true })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

export async function login(ctx) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
  const machine = os.hostname()
  const start = await request(ctx.api, '/api/dev-cli/start', {
    body: { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), machine, os: `${os.type()} ${os.release()}` },
  })
  if (start.status !== 200) throw refusal(start)
  const page = `${ctx.web}/cli/approve`
  say(`Open ${page} and enter the code ${start.data.user_code} for this machine (${machine}).`)
  if (!ctx.noBrowser) openBrowser(page)

  const until = Date.now() + start.data.expires_in * 1000
  let misses = 0
  while (Date.now() < until) {
    await sleep(start.data.interval * 1000)
    let r
    try {
      r = await request(ctx.api, '/api/dev-cli/poll', { body: { device_code: start.data.device_code }, key: privateKey })
    } catch (e) {
      if (++misses > 5) throw e
      continue
    }
    misses = 0
    if (r.status === 429) {
      await sleep(10_000)
      continue
    }
    if (r.status !== 200) throw refusal(r)
    if (r.data.status === 'pending') continue
    if (r.data.status !== 'approved') throw new Fail(r.data.status === 'denied' ? 'The sign-in was refused.' : 'The code expired. Run login again.')
    const entry = {
      token: r.data.token,
      privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
      expiresAt: r.data.expires_at,
      maxExpiresAt: r.data.max_expires_at,
      email: r.data.member?.email,
    }
    const kept = ctx.store.save(entry)
    say(`Signed in as ${entry.email}.${kept ? '' : ' No keychain here (macOS security or Linux secret-tool), so this sign-in lasts for this run only.'}`)
    return entry
  }
  throw new Fail('Nobody approved the code in time. Run login again.')
}

async function signInFirst(ctx) {
  // A job with nobody watching would only wait ten minutes and fail.
  if (process.env.CI || !(process.stdin.isTTY || process.stderr.isTTY)) throw new Fail(`This terminal is not signed in. Run: ${SIGN_IN}`)
  return login(ctx)
}

async function fromController(ctx, sets) {
  let entry = ctx.store.load()
  if (entry && Date.parse(entry.expiresAt) <= Date.now()) entry = null
  entry ??= await signInFirst(ctx)

  if (Date.parse(entry.expiresAt) - Date.now() < 2 * 3600_000 && Date.parse(entry.maxExpiresAt) - Date.parse(entry.expiresAt) > 60_000) {
    const r = await signed(ctx, entry, '/api/dev-cli/renew', {})
    if (r.status === 200) {
      entry = { ...entry, expiresAt: r.data.expires_at }
      ctx.store.save(entry)
    }
  }

  let r = await signed(ctx, entry, '/api/dev-cli/bundle', { sets }, 60_000)
  if (r.status === 401) {
    ctx.store.drop()
    entry = await signInFirst(ctx)
    r = await signed(ctx, entry, '/api/dev-cli/bundle', { sets }, 60_000)
  }
  if (r.status !== 200 || !r.data?.sets) throw refusal(r)
  return { sets: r.data.sets, warnings: r.data.warnings || [], who: entry.email }
}

// The old way in, for whoever already has AWS access: same secrets, still never written down.
async function fromAws(sets) {
  const { loadSecretEnv } = await import('../shared/store-core/src/lib/secrets/index.mjs')
  const out = { sets: {}, warnings: ['Read with your AWS sign-in: credentials added in the controller are not included.'], who: 'your AWS sign-in' }
  for (const set of sets) {
    try {
      out.sets[set] = (await loadSecretEnv(SETS[set], { backend: 'aws', region: process.env.AWS_REGION || 'us-east-1' })).values
    } catch (e) {
      throw new Fail(`Could not read "${SETS[set]}" with your AWS sign-in: ${e.message}`)
    }
  }
  return out
}

export function parseEnvFile(text) {
  const out = {}
  for (const line of text.split('\n')) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m) continue
    const quoted = /^(["'])(.*)\1(?:\s+#.*)?$/.exec(m[2])
    if (!quoted) out[m[1]] = m[2].replace(/\s+#.*$/, '')
    else out[m[1]] = quoted[1] === '"' ? quoted[2].replace(/\\n/g, '\n').replace(/\\r/g, '\r') : quoted[2]
  }
  return out
}

/** .env.local.overrides (a developer's own local settings): the repo root's for the apps, then the folder's. */
export function overridesFor(sets, cwd = process.cwd(), root = REPO_ROOT) {
  const dirs = new Set([...(sets.includes('app') ? [root] : []), ...(resolve(cwd) === resolve(root) ? [] : [resolve(cwd)])])
  const out = {}
  for (const dir of dirs) {
    const file = join(dir, '.env.local.overrides')
    if (existsSync(file)) Object.assign(out, parseEnvFile(readFileSync(file, 'utf8')))
  }
  return out
}

/**
 * The command's environment: the shell's, plus the bundles (later sets win), plus local overrides. What the developer
 * set in the shell stays; what an outer team-env injected does not count as theirs. `reload` drops those first.
 */
export function childEnv(shell, { sets, bundles = [], overrides = {}, reload = true }) {
  const env = { ...shell }
  const injected = new Set((shell.JEFFI_TEAM_ENV_NAMES || '').split(',').filter(Boolean))
  if (reload) {
    for (const name of injected) delete env[name]
    injected.clear()
  }
  const wanted = {}
  const refused = []
  for (const values of bundles) {
    for (const [k, v] of Object.entries(values || {})) {
      if (!NAME.test(k) || NEVER.test(k) || typeof v !== 'string' || v.includes('\0')) refused.push(k)
      else wanted[k] = v
    }
  }
  for (const [k, v] of Object.entries(overrides)) if (!k.startsWith('JEFFI_TEAM_ENV')) wanted[k] = v

  const kept = []
  for (const [k, v] of Object.entries(wanted)) {
    if (env[k] !== undefined && !injected.has(k)) kept.push(k)
    else {
      env[k] = v
      injected.add(k)
    }
  }
  env.JEFFI_TEAM_ENV = sets.join(',')
  env.JEFFI_TEAM_ENV_NAMES = [...injected].join(',')
  return { env, names: Object.keys(wanted).sort(), kept, refused }
}

export function exec(command, env, start = spawn) {
  return new Promise((done) => {
    const child = start(command[0], command.slice(1), { stdio: 'inherit', env })
    // A terminal's Ctrl-C reaches the child by itself; sending it twice would force-kill some tools.
    const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [signal, () => !(signal === 'SIGINT' && process.stdin.isTTY) && child.kill(signal)])
    for (const [signal, fn] of handlers) process.on(signal, fn)
    const end = (code) => {
      for (const [signal, fn] of handlers) process.off(signal, fn)
      done(code)
    }
    child.on('error', (e) => {
      say(`Could not start ${command[0]} (${e.code || e.name}).`)
      end(127)
    })
    child.on('exit', (code, signal) => end(code ?? 128 + (os.constants.signals[signal] || 0)))
  })
}

export function staleEnvFiles(root = REPO_ROOT) {
  return ENV_DIRS.map((dir) => join(root, dir, '.env.local')).filter((file) => {
    try {
      lstatSync(file)
      return true
    } catch {
      return false
    }
  })
}

function clean(flags) {
  const files = staleEnvFiles()
  if (!files.length) {
    say('No .env.local files on disk.')
    return 0
  }
  for (const file of files) {
    if (flags.yes) unlinkSync(file)
    say(`${flags.yes ? 'Deleted' : 'Found'} ${relative(REPO_ROOT, file)}`)
  }
  if (!flags.yes) say('Move anything you added by hand into .env.local.overrides, then: node infra/scripts/team-env.mjs clean --yes')
  return 0
}

async function run(ctx, flags, command) {
  if (!command.length) throw new Fail('Put the command after --, for example: run -- npm run dev')
  const loaded = (process.env.JEFFI_TEAM_ENV || '').split(',').filter(Boolean)
  // Started by another team-env that already has these sets: only this folder's overrides are new.
  if (loaded.length && flags.sets.every((s) => loaded.includes(s))) {
    return exec(command, childEnv(process.env, { sets: loaded, overrides: overridesFor(flags.sets), reload: false }).env)
  }

  const got = flags.from === 'aws' ? await fromAws(flags.sets) : await fromController(ctx, flags.sets)
  for (const warning of got.warnings) say(warning)
  const missing = flags.sets.filter((s) => !got.sets[s])
  if (missing.length === flags.sets.length) throw new Fail(`No credentials came back for ${missing.join(', ')}. Ask which ones your role gets.`)
  if (missing.length) say(`Nothing for ${missing.join(', ')}.`)

  const overrides = overridesFor(flags.sets)
  const { env, names, kept, refused } = childEnv(process.env, { sets: flags.sets, bundles: flags.sets.map((s) => got.sets[s]), overrides })
  const local = Object.keys(overrides).length
  say(`${names.length} values for ${flags.sets.join(', ')} (${got.who})${local ? `, ${local} from .env.local.overrides` : ''}. Nothing written to disk.`)
  if (kept.length) say(`Kept from your shell: ${kept.join(', ')}`)
  if (refused.length) say(`Not passed on: ${refused.join(', ')}`)
  if (flags.names) say(names.join(' '))
  if (staleEnvFiles().length) say('A .env.local from the old loader is still on disk. See: node infra/scripts/team-env.mjs clean')
  return exec(command, env)
}

export async function main(argv) {
  const { command, flags, cmd } = parseArgs(argv)
  if (['help', '--help', '-h'].includes(command)) {
    process.stdout.write(HELP)
    return 0
  }
  if (command === 'clean') return clean(flags)
  if (!['login', 'run', 'status', 'logout'].includes(command)) throw new Fail(`Unknown command "${command}". Try: node infra/scripts/team-env.mjs help`)
  const ctx = { ...origins(flags), noBrowser: flags.noBrowser }
  ctx.store = tokenStore(ctx.api)

  if (command === 'run') return run(ctx, flags, cmd)
  if (command === 'login') {
    await login(ctx)
    return 0
  }
  const entry = ctx.store.load()
  if (command === 'status') {
    const live = entry && Date.parse(entry.expiresAt) > Date.now()
    say(live ? `Signed in to ${ctx.api} as ${entry.email} until ${entry.expiresAt} (renewable to ${entry.maxExpiresAt}).` : `Not signed in to ${ctx.api}.`)
    return live ? 0 : 1
  }
  if (entry) {
    try {
      const r = await signed(ctx, entry, '/api/dev-cli/logout', {})
      if (r.status !== 200 && r.status !== 401) say(`The controller did not revoke it (${r.status}). Revoke it under Team & access, Dev credentials.`)
    } catch (e) {
      say(`${e.message} Revoke it under Team & access, Dev credentials.`)
    }
    ctx.store.drop()
  }
  say('Signed out on this machine.')
  return 0
}

const invoked = () => {
  try {
    return !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
  } catch {
    return false
  }
}

if (invoked()) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      say(e instanceof Fail ? e.message : `Failed: ${e.message}`)
      process.exit(1)
    }
  )
}

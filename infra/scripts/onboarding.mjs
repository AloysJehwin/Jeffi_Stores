#!/usr/bin/env node
// `npm run setup`: from a fresh clone to an app you can sign in to. Safe to run again. Writes only to a local
// database. Node built-ins only, because it runs before npm install. Guide: infra/docs/LOCAL_DEVELOPMENT.md.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  APPS, DEFAULT_DB, ENV_FILE, OFFLINE_MARK, OVERRIDES_FILE, PROFILES, REDIS_URL, TEAM_ENV,
  appendMissing, ask, at, capture, confirm, envLines, exists, hasTeamEnv, isLocalDbUrl, linkAppEnv, ok, parseArgs,
  readEnv, readState, readText, redisUp, skip, step, stream, warn, works, writeState,
} from './dev/env.mjs'
import {
  CORE_TABLES, databaseExists, dbName, ensureDatabase, ensureFlagshipTenant, ensureLocalAdmin, loadSchema, missingTables,
  pgEnv, query, seedReference, serverInfo,
} from './dev/database.mjs'

const HELP = `npm run setup -- [options]

  --profile <name>      ${Object.keys(PROFILES).join(' | ')}
  --creds <mode>        team | aws | offline | skip
  --db-url <url>        local Postgres (default: your user on localhost:5432/${DEFAULT_DB})
  --admin-email <mail>  throwaway local admin (default dev-admin@jeffi.test)
  --tenant <slug>       also create a local store with its own database
  --test-db             also create jeffi_test
  --with <list>         extras: mobile,ai,browsers,voice
  --reload-schema       run the schema files again, for tables added since the database was set up
  --check               report what is missing and change nothing
  --yes                 answer yes to every question`

const { flags, rest } = parseArgs(process.argv.slice(2), ['profile', 'creds', 'db-url', 'admin-email', 'tenant', 'with'])
const CHECK = Boolean(flags.check)
const YES = Boolean(flags.yes)
const mac = process.platform === 'darwin'

let count = 0
let problems = 0
const next = (title, why) => step(`${++count}. ${title}`, why)
const firstLine = text => String(text || '').split('\n')[0].slice(0, 200)

function die(message) {
  warn(message)
  console.log('\nFix the line marked !! and run npm run setup again. Finished steps are skipped.')
  process.exit(1)
}
function blocker(message) {
  if (!CHECK) die(message)
  warn(message)
  problems++
  return false
}
async function waitFor(check, seconds = 20) {
  for (let i = 0; i < seconds; i++) {
    const result = await check()
    if (result) return result
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  return false
}

function checkTools() {
  next('Tools', 'Node runs the apps, npm installs their packages, git manages the code.')
  const version = process.versions.node
  const [major, minor] = version.split('.').map(Number)
  const fix = 'Install 22 with: brew install fnm && fnm install 22 && fnm use 22 (or nvm install 22 && nvm use 22)'
  if (major < 20 || (major === 20 && minor < 19)) blocker(`Node ${version} is too old; 20.19 or newer is needed. ${fix}`)
  else if (major < 22 || (major === 22 && minor < 13)) warn(`Node ${version} runs the apps, but 22 is recommended. ${fix}`)
  else ok(`Node ${version}`)
  for (const tool of ['npm', 'git']) works(tool) ? ok(tool) : blocker(`${tool} is not installed`)
}

async function chooseProfile() {
  let name = flags.profile || rest[0] || readState().profile
  if (!name && process.stdin.isTTY && !YES && !CHECK) {
    name = await ask(`Which part will you work on? ${Object.keys(PROFILES).join(', ')} [admin]`, 'admin')
  }
  name = name || 'admin'
  if (!PROFILES[name]) die(`unknown profile "${name}". Choose one of: ${Object.keys(PROFILES).join(', ')}`)
  return name
}

function adminEmail() {
  const email = String(flags['admin-email'] || readState().adminEmail || 'dev-admin@jeffi.test').toLowerCase()
  if (!/^[^\s@,]+@[^\s@,]+$/.test(email)) die(`"${email}" is not an email address`)
  return email
}

function databaseUrl() {
  const given = flags['db-url'] || readEnv(OVERRIDES_FILE).DATABASE_URL
  if (given) {
    if (!isLocalDbUrl(given) || !dbName(given)) die('the database URL (--db-url or .env.local.overrides) must name a database on this machine')
    return given
  }
  const current = readEnv(ENV_FILE).DATABASE_URL
  if (current && isLocalDbUrl(current) && dbName(current)) return current
  return `postgresql://${encodeURIComponent(os.userInfo().username)}@localhost:5432/${DEFAULT_DB}`
}

// Homebrew keeps versioned Postgres and libpq off PATH.
const brewDirs = ['/opt/homebrew/opt', '/usr/local/opt']
const PG_VERSIONS = ['17', '18', '16', '15', '14']
const brewPostgres = () => PG_VERSIONS.map(v => `postgresql@${v}`).find(f => brewDirs.some(d => fs.existsSync(path.join(d, f))))
function addPostgresToPath() {
  if (works('psql')) return null
  for (const formula of [...PG_VERSIONS.map(v => `postgresql@${v}`), 'libpq']) {
    for (const dir of brewDirs) {
      const bin = path.join(dir, formula, 'bin')
      if (!fs.existsSync(path.join(bin, 'psql'))) continue
      process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`
      return bin
    }
  }
  return null
}

const PG_INSTALL = mac
  ? 'brew install postgresql@17 pgvector && brew services start postgresql@17'
  : 'sudo apt install postgresql postgresql-client, then the matching postgresql-<version>-pgvector'
const PG_DOCKER = 'docker run -d --name jeffi-pg -p 127.0.0.1:5432:5432 -e POSTGRES_HOST_AUTH_METHOD=trust pgvector/pgvector:pg16'
const isAuthError = error => /password|authentication|role ".*" does not exist/i.test(error || '')

async function ensurePostgres(url) {
  next('Postgres', 'The database every app reads and writes. Only a server on this machine is used.')
  const brew = mac && works('brew')
  let added = addPostgresToPath()
  if (!works('psql')) {
    if (brew && !CHECK && (await confirm('Postgres is not installed. Install postgresql@17 and pgvector with Homebrew?', { yes: YES, def: true }))) {
      stream('brew', ['install', 'postgresql@17', 'pgvector'])
      added = addPostgresToPath()
    }
    if (!works('psql')) return blocker(`psql was not found. ${PG_INSTALL}. Or run the server in Docker (${PG_DOCKER}) and install only the client.`)
  }
  if (added) warn(`add ${added} to PATH in your shell profile so you can use psql yourself`)
  let info = serverInfo(url)
  const formula = brew ? brewPostgres() : null
  if (!info.up && !isAuthError(info.error) && formula && !CHECK) {
    if (await confirm(`Postgres is not running. Start it (brew services start ${formula})?`, { yes: YES, def: true })) {
      stream('brew', ['services', 'start', formula])
      await waitFor(() => serverInfo(url).up)
      info = serverInfo(url)
    }
  }
  if (!info.up) {
    const hint = isAuthError(info.error)
      ? 'Pass your own login: npm run setup -- --db-url postgresql://<user>:<password>@localhost:5432/' + DEFAULT_DB
      : `Start it: ${mac ? 'brew services start postgresql@17' : 'sudo systemctl start postgresql'} (or Docker: ${PG_DOCKER})`
    return blocker(`cannot reach Postgres: ${firstLine(info.error)}\n         ${hint}`)
  }
  if (info.major < 14) return blocker(`Postgres ${info.major} is too old; use 16 or 17`)
  ok(`Postgres ${info.major} is running`)
  if (!info.vector) {
    return blocker(`the pgvector extension is missing. ${mac ? 'brew install pgvector (built for postgresql@17 and @18)' : `sudo apt install postgresql-${info.major}-pgvector`}`)
  }
  ok('pgvector is available')
  return true
}

async function ensureRedis() {
  next('Redis', 'Holds sign-in codes and live updates. Optional: without it the apps keep these in memory.')
  if (await redisUp()) {
    ok('Redis is running')
    return true
  }
  if (!CHECK && mac && works('brew') && (await confirm('Redis is not running. Install and start it with Homebrew?', { yes: YES, def: true }))) {
    if (works('redis-server') || stream('brew', ['install', 'redis'])) stream('brew', ['services', 'start', 'redis'])
    if (await waitFor(redisUp)) {
      ok('Redis started')
      return true
    }
  }
  const how = mac ? 'brew services start redis' : 'sudo apt install redis-server'
  warn(`no Redis on 127.0.0.1:6379. ${how}, or carry on without it (shopper sign-in codes then cannot be read)`)
  return false
}

// Jeffi-ERP workspace only: the service folders are separate repositories cloned by oss/assemble.mjs.
async function assembleWorkspace() {
  if (!exists('oss', 'assemble.mjs') || exists('storefront-service', 'package.json')) return
  next('Service repositories', 'This is the Jeffi-ERP workspace: each service is its own repository.')
  if (!CHECK && (await confirm('Clone them now (node oss/assemble.mjs)?', { yes: YES, def: true }))) {
    if (stream(process.execPath, ['oss/assemble.mjs'])) return ok('repositories cloned')
  }
  blocker('service folders are missing; run node oss/assemble.mjs')
}

async function installPackages() {
  next('Packages', 'npm packages for the apps and small services. The phone app, test browsers and Python are left out.')
  const modules = at('node_modules')
  let stat = null
  try {
    stat = fs.lstatSync(modules)
  } catch {}
  if (stat?.isSymbolicLink()) return skip('node_modules is a link to another checkout; left alone')
  if (stat) {
    if (matchesLock(path.join(modules, '.package-lock.json'), at('package-lock.json'))) return skip('already installed')
    if (CHECK) return warn('installed packages differ from package-lock.json')
    if (!(await confirm('Packages are out of date. Reinstall (npm ci deletes node_modules first)?', { yes: YES }))) return warn('kept the installed packages')
  }
  if (CHECK) return warn('packages are not installed yet')
  console.log('   npm ci (several minutes the first time)')
  if (!stream('npm', ['ci', '--include=dev', '--no-audit', '--no-fund'])) die('npm ci failed; see the messages above')
  ok('installed')
}

// What npm recorded as installed against the lockfile, by version: file times change with every checkout.
function matchesLock(installedFile, lockFile) {
  try {
    const have = JSON.parse(readText(installedFile)).packages
    return Object.entries(JSON.parse(readText(lockFile)).packages).every(
      ([key, pkg]) => !key.includes('node_modules/') || pkg.link || pkg.optional || have[key]?.version === pkg.version
    )
  } catch {
    return false
  }
}

const EXTRAS = {
  mobile: { what: 'the phone app (Expo), about 3 GB', done: 'mobile-service/client/node_modules', run: [['npm', 'ci', '--prefix', 'mobile-service/client']] },
  ai: { what: 'ai-gateway-service packages', done: 'ai-gateway-service/node_modules', run: [['npm', 'ci', '--prefix', 'ai-gateway-service']] },
  browsers: { what: 'the Chromium used by UI tests', run: [['npx', 'playwright', 'install', 'chromium']] },
  voice: {
    what: 'the Python voice service (needs python3.12)',
    done: 'voice-service/.venv',
    run: [
      ['python3.12', '-m', 'venv', 'voice-service/.venv'],
      ['voice-service/.venv/bin/pip', 'install', '-r', 'voice-service/requirements.txt', '-r', 'voice-service/requirements-dev.txt'],
    ],
  },
}

async function installExtras() {
  const wanted = typeof flags.with === 'string' ? flags.with.split(',').filter(Boolean) : []
  if (!wanted.length) return
  next('Extras', 'Only what you asked for with --with.')
  for (const name of wanted) {
    const extra = EXTRAS[name]
    if (!extra) {
      warn(`unknown extra "${name}" (${Object.keys(EXTRAS).join(', ')})`)
      continue
    }
    if (extra.done && exists(extra.done)) skip(`${name} is already installed`)
    else if (CHECK) warn(`${name} is not installed`)
    else if (extra.run.every(([cmd, ...args]) => stream(cmd, args))) ok(`installed ${extra.what}`)
    else warn(`could not install ${extra.what}`)
  }
}

async function writeSettings(url, email, redisOk) {
  next('Local settings', ".env.local.overrides keeps every app on this machine's database with mail and messages off. Never committed.")
  const wanted = {
    DATABASE_URL: url, CONTROL_PLANE_DATABASE_URL: url, MESSAGING_DATABASE_URL: url, DOCUMENTS_DATABASE_URL: url,
    DB_SSL: 'disable', RDS_IAM_AUTH: 'false', CONTROL_PLANE_IAM_AUTH: 'false',
    ...(redisOk ? { REDIS_URL } : {}),
    // SMS and WhatsApp switches are defaults: Site Controls in the database can turn them on.
    MAIL_DISABLED: 'true', SMS_DISABLED: 'true', WHATSAPP_DISABLED: 'true', ADSENSE_DISABLED: 'true',
    IN_PROCESS_CRON: 'false', TENANT_MTLS_ENFORCED: 'false',
    CONTROLLER_OWNER_EMAILS: `admin@jeffistores.in,${email}`,
  }
  const have = readEnv(OVERRIDES_FILE)
  const remote = Object.keys(have).filter(k => k.endsWith('DATABASE_URL') && !isLocalDbUrl(have[k]))
  if (remote.length) return blocker(`.env.local.overrides points ${remote.join(', ')} away from this machine; change or remove it`)
  if (flags['db-url'] && have.DATABASE_URL && have.DATABASE_URL !== url) warn('.env.local.overrides already has another DATABASE_URL; edit it to match --db-url')
  const missing = Object.keys(wanted).filter(k => !(k in have))
  if (!missing.length) return skip('already set')
  if (CHECK) return warn(`would add: ${missing.join(', ')}`)
  const existing = fs.existsSync(ENV_FILE)
  if (existing && !(await confirm(`Add ${missing.join(', ')} to .env.local.overrides?`, { yes: YES, def: true }))) {
    return warn('left as it is; check that DATABASE_URL points at your local database')
  }
  appendMissing(OVERRIDES_FILE, wanted)
  ok(`added ${missing.join(', ')}`)
}

function writeOfflineEnv() {
  if (fs.existsSync(ENV_FILE) && !readText(ENV_FILE).startsWith(OFFLINE_MARK)) return skip('.env.local exists and setup did not make it; left as it is')
  const secret = () => crypto.randomBytes(32).toString('hex')
  const site = 'http://localhost:3000'
  const defaults = {
    JWT_SECRET: secret(), MFA_ENCRYPTION_KEY: secret(), CRON_SECRET: secret(), SERVICE_AUTH_SECRET: secret(), SOCIAL_TOKEN_ENC_KEY: secret(),
    NEXT_PUBLIC_SITE_URL: site, NEXT_PUBLIC_BASE_URL: site, APP_URL: site, NEXT_PUBLIC_APP_URL: site,
    ADMIN_BASE_URL: 'http://admin.localhost:3000',
    AWS_REGION: 'us-east-1', S3_BUCKET_NAME: 'local-dev-bucket', S3_KEY_PREFIX: 'dev',
    ENABLE_RAZORPAY: 'false', NEXT_PUBLIC_ENABLE_RAZORPAY: 'false', ENABLE_UPI: 'false', ENABLE_GST: 'false', NEXT_PUBLIC_ENABLE_GST: 'false',
    AI_GATEWAY_URL: 'http://127.0.0.1:8080', RAG_PG_HOST: '127.0.0.1',
  }
  // Values already there win, so sessions and enrolled authenticators survive another run.
  const values = { ...defaults, ...readEnv(ENV_FILE), ...readEnv(OVERRIDES_FILE) }
  fs.writeFileSync(ENV_FILE, `${OFFLINE_MARK}\n${envLines(values).join('\n')}\n`, { mode: 0o600 })
  linkAppEnv()
  ok('wrote .env.local with throwaway keys for this machine (uploads, payments, mail and AI will not work)')
}

async function credentials() {
  next('Credentials', 'Keys the apps need. Team sign-in keeps them in memory; offline mode makes throwaway ones.')
  let mode = flags.creds
  if (mode && !['team', 'aws', 'offline', 'skip'].includes(mode)) die('--creds is team, aws, offline or skip')
  let remember = mode
  if (mode === 'team' && !hasTeamEnv()) mode = remember = undefined
  if (!hasTeamEnv() && (!mode || flags.creds === 'team')) skip(`team sign-in (${TEAM_ENV}) is not in this checkout yet`)
  mode = mode || (hasTeamEnv() ? 'team' : fs.existsSync(ENV_FILE) && !readText(ENV_FILE).startsWith(OFFLINE_MARK) ? 'keep' : 'offline')
  if (CHECK) return ok(`would use: ${mode}`)

  if (mode === 'team') {
    if (stream(process.execPath, [TEAM_ENV, 'login'])) {
      remember = 'team'
      ok('signed in to the controller')
    } else {
      warn('sign-in did not finish. Ask a maintainer to approve your access, then run npm run setup again. Using offline keys for now.')
      mode = remember = 'offline'
    }
  }
  if (mode === 'aws') {
    // Nothing is written: dev:profile reads the secrets into memory on each start.
    if (!stream(process.execPath, [TEAM_ENV, 'run', '--from', 'aws', '--', process.execPath, '-e', ''])) die('could not read the dev secrets. Ask a maintainer for AWS access, or use --creds offline')
    ok('your AWS sign-in can read the dev secrets; npm run dev:profile starts the apps with them')
  }
  if (mode === 'offline') writeOfflineEnv()
  if (mode === 'keep') skip('keeping your .env.local')
  if (mode === 'skip') skip('not touched')
  writeState({ creds: remember })
}

async function database(url, email) {
  const name = dbName(url)
  next('Database', `Creates ${name} if needed, loads every service's tables, then adds the plans and your local admin.`)
  if (CHECK) {
    if (databaseExists(url, name).out !== '1') return warn(`${name} does not exist yet`)
    const gone = missingTables(url)
    return gone.length ? warn(`${name} is missing: ${gone.join(', ')}`) : ok(`${name} has the core tables`)
  }
  const made = ensureDatabase(url, name)
  if (!made.ok) die(`could not create ${name}: ${firstLine(made.err)}`)
  made.created ? ok(`created ${name}`) : skip(`${name} exists`)

  const missing = missingTables(url)
  let load = missing.length > 0 || Boolean(flags['reload-schema'])
  if (!made.created && missing.length && missing.length < CORE_TABLES.length) {
    load = await confirm(`${name} lacks ${missing.join(', ')}. Add the missing tables?`, { yes: YES, def: true })
  }
  if (load) {
    console.log('   loading the schema (a minute or two)')
    const result = await loadSchema(url)
    const gone = missingTables(url)
    if (!result.ok || gone.length) die(`the schema did not load (missing ${gone.join(', ')}). ${firstLine(result.errors[0])}`)
    ok(`loaded ${result.files} schema files`)
    if (result.errors.length) {
      const note = flags['reload-schema'] ? ' (expected for things that already exist)' : ''
      warn(`${result.errors.length} statements failed${note}; first: ${firstLine(result.errors[0])}`)
    }
  } else if (!missing.length) skip('core tables are there (--reload-schema picks up later schema changes)')

  if (query(url, 'select count(*) from plans').out === '0' || flags['reload-schema']) {
    const seeded = await seedReference(url)
    seeded.ok ? ok('added the plans') : warn(`plans not added: ${firstLine(seeded.err)}`)
  } else skip('plans are there')
  const flagship = ensureFlagshipTenant(url)
  if (!flagship.ok) warn(`platform store row not added: ${firstLine(flagship.err)}`)
  const admin = ensureLocalAdmin(url, email)
  admin.ok ? ok(`local admin ${email}`) : warn(`local admin not created: ${firstLine(admin.err)}`)
}

function testDatabase(url) {
  next('Test database', 'jeffi_test is a separate database that the DB-backed tests may wipe.')
  if (!exists('infra', 'scripts', 'setup-test-db.sh')) return skip('infra/scripts/setup-test-db.sh is not in this checkout')
  if (CHECK) return skip('not created by --check')
  const made = ensureDatabase(url, 'jeffi_test')
  if (!made.ok) return warn(`could not create jeffi_test: ${firstLine(made.err)}`)
  const target = new URL(url)
  target.pathname = '/jeffi_test'
  target.search = ''
  const env = pgEnv(target.href)
  target.password = ''
  stream('bash', ['infra/scripts/setup-test-db.sh', target.href], { env }) ? ok('jeffi_test is ready') : warn('jeffi_test setup failed')
}

function localStore(url, slug, email) {
  next('Local store', `A store with its own database at http://${slug}.localhost:3000.`)
  const tsx = at('node_modules', '.bin', 'tsx')
  if (!exists('infra', 'scripts', 'local-tenant.ts') || !fs.existsSync(tsx)) return skip('needs infra/scripts/local-tenant.ts and installed packages')
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) return warn('store names use lowercase letters, digits and hyphens')
  if (CHECK) return skip('not created by --check')
  const env = { ...process.env, DATABASE_URL: url, CONTROL_PLANE_DATABASE_URL: url, DB_SSL: 'disable' }
  if (!stream(tsx, ['infra/scripts/local-tenant.ts', slug, '--plan', 'growth'], { env })) return warn('the store was not created')
  if (!stream(tsx, ['infra/scripts/local-tenant-admin.ts', slug, email], { env })) return warn('the store admin was not created')
  ok(`store admin: http://admin-${slug}.localhost:3000/login`)
}

function finish(profile, email) {
  const apps = PROFILES[profile]
  writeState({ profile, adminEmail: email })
  console.log('\n== Ready')
  console.log(`   Start:    npm run dev:profile ${profile}`)
  console.log(`   Open:     ${apps.map(app => APPS[app].url).join('\n             ')}`)
  if (apps.some(app => ['admin', 'controller'].includes(app))) {
    console.log(`   Sign in:  ${email}, code 000000 (development only; ADMIN_DEV_OTP replaces it if set).`)
    console.log('             The first sign-in asks you to add a passkey or an authenticator app.')
  }
  if (apps.includes('storefront')) console.log('   Shopper:  (storefront and business) any email; read its code with: redis-cli get otp:<email>')
  console.log('   Guide:    infra/docs/LOCAL_DEVELOPMENT.md')
}

async function main() {
  if (flags.help) return console.log(HELP)
  if (process.platform === 'win32') die('on Windows, run this inside WSL2 (Ubuntu)')
  console.log(CHECK ? 'Checking this machine. Nothing will be changed.' : 'Setting up Jeffi Stores for local development. Safe to run again.')
  checkTools()
  const profile = await chooseProfile()
  const email = adminEmail()
  const url = databaseUrl()
  const postgres = await ensurePostgres(url)
  const redisOk = await ensureRedis()
  await assembleWorkspace()
  await installPackages()
  await installExtras()
  await writeSettings(url, email, redisOk)
  await credentials()
  if (postgres) {
    await database(url, email)
    if (flags['test-db']) testDatabase(url)
    if (typeof flags.tenant === 'string') localStore(url, flags.tenant, email)
  }
  if (CHECK) {
    console.log(problems ? `\n${problems} thing(s) block a local run.` : '\nNothing blocks a local run.')
    process.exitCode = problems ? 1 : 0
    return
  }
  if (!capture('git', ['config', 'user.email']).stdout?.trim()) warn('git has no user.email yet; set it before your first commit')
  finish(profile, email)
}

await main()

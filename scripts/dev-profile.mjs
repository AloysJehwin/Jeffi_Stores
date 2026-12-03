#!/usr/bin/env node
// `npm run dev:profile <name>`: the router plus only the apps you need, with a memory cap per app.
// Guide: docs/LOCAL_DEVELOPMENT.md.
import os from 'node:os'
import {
  APPS, ENV_FILE, OFFLINE_MARK, OVERRIDES_FILE, PROFILES, SERVICES, TEAM_ENV,
  at, exists, hasTeamEnv, isLocalDbUrl, parseArgs, portBusy, readEnv, readState, readText, stream, warn,
} from './dev/env.mjs'

const HELP = `npm run dev:profile <profile> [-- options]

Profiles
${Object.entries(PROFILES).map(([name, apps]) => `  ${name.padEnd(11)} ${apps.join(', ')}`).join('\n')}

Options (after --)
  --only <list>    exactly these apps or services instead of a profile
  --with <list>    add apps, or services: ${Object.keys(SERVICES).join(', ')}
  --creds <mode>   team | aws | offline | keep (default: team when ${TEAM_ENV} exists)
  --heap <MB>      JavaScript heap per Next app (also DEV_HEAP_MB)
  --no-deps        do not add the storefront next to admin, business or controller`

const argv = process.argv.slice(2)
const { flags, rest } = parseArgs(argv, ['only', 'with', 'creds', 'heap'])
const list = value => (typeof value === 'string' ? value.split(',').map(v => v.trim()).filter(Boolean) : [])

function fail(message) {
  warn(message)
  process.exit(1)
}

function selection() {
  const profile = rest[0] || (flags.only ? null : readState().profile)
  if (!flags.only && !profile) {
    console.log(HELP)
    process.exit(1)
  }
  if (profile && !PROFILES[profile]) fail(`unknown profile "${profile}". ${Object.keys(PROFILES).join(', ')}`)
  const names = new Set([...(flags.only ? list(flags.only) : PROFILES[profile]), ...list(flags.with)])
  for (const name of names) if (!APPS[name] && !SERVICES[name]) fail(`unknown app or service "${name}"`)
  if (!flags['no-deps'] && ['admin', 'business', 'controller'].some(n => names.has(n))) names.add('storefront')
  const apps = Object.keys(APPS).filter(n => names.has(n))
  const services = Object.keys(SERVICES).filter(n => names.has(n))
  for (const name of apps) if (!exists(APPS[name].dir)) fail(`${APPS[name].dir} is not in this checkout`)
  for (const name of services) if (!exists(SERVICES[name].dir)) fail(`${SERVICES[name].dir} is not in this checkout`)
  return { apps, services }
}

function credsMode() {
  let mode = flags.creds || process.env.JEFFI_CREDS || readState().creds
  if (mode === 'skip') mode = 'keep'
  if (mode && !['team', 'aws', 'offline', 'keep'].includes(mode)) fail('--creds is team, aws, offline or keep')
  if (mode === 'team' && !hasTeamEnv()) {
    warn(`${TEAM_ENV} is not in this checkout; using another way`)
    mode = undefined
  }
  return mode || (hasTeamEnv() ? 'team' : readText(ENV_FILE).startsWith(OFFLINE_MARK) ? 'offline' : 'aws')
}

// next dev lets each app take half the machine's memory unless NODE_OPTIONS says otherwise.
function heapOptions(appCount) {
  const current = process.env.NODE_OPTIONS || ''
  if (current.includes('max-old-space-size') && !flags.heap) return { options: current, heap: null }
  const share = Math.floor((os.totalmem() / 1048576 / 2) / Math.max(1, appCount))
  const heap = Number(flags.heap || process.env.DEV_HEAP_MB) || Math.min(4096, Math.max(2048, share))
  return { options: `${current} --max-old-space-size=${heap}`.trim(), heap }
}

function commands({ apps, services }, mode) {
  const overrides = readEnv(OVERRIDES_FILE)
  // .env.local.overrides beats .env.local, so the database stays local; a variable set in the shell still wins
  // (team-env does the same with what it injects).
  const env = { ...overrides, ...process.env }
  const database = env.DATABASE_URL || readEnv(ENV_FILE).DATABASE_URL
  if (database && !isLocalDbUrl(database)) warn('DATABASE_URL is not on this machine. Run npm run setup to add .env.local.overrides.')
  const { options, heap } = heapOptions(apps.length)
  // Services never read the root .env.local themselves.
  const rootFile = mode === 'offline' || mode === 'keep' ? readEnv(ENV_FILE) : {}

  const out = [{ name: 'router', command: 'npm run -s dev:router', env, prefixColor: 'gray' }]
  for (const name of apps) {
    out.push({ name, command: `npm run -s dev:app:${name}`, env: { ...env, NODE_OPTIONS: options }, prefixColor: APPS[name].color })
  }
  for (const name of services) {
    const { dir, port } = SERVICES[name]
    // aws: the service's own predev fetches its secret. Otherwise run its server with what is already in memory.
    const own = exists(dir, '.env.local') ? '--env-file=.env.local ' : ''
    const css = name === 'documents' ? 'npm run -s build:css && ' : ''
    out.push({
      name,
      command: mode === 'aws' ? 'npm run -s dev' : `${css}node ${own}--import tsx --watch src/server.ts`,
      cwd: at(dir),
      env: { ...rootFile, ...env, PORT: String(port) },
      prefixColor: 'white',
    })
  }
  return { out, heap }
}

async function main() {
  if (flags.help) return console.log(HELP)
  const picked = selection()
  const mode = credsMode()

  if (!flags.inner) {
    const ports = [Number(process.env.DEV_ROUTER_PORT || 3000), ...picked.apps.map(n => APPS[n].port), ...picked.services.map(n => SERVICES[n].port)]
    for (const port of ports) {
      if (await portBusy(port)) fail(`port ${port} is in use. See what holds it: lsof -nP -iTCP:${port} -sTCP:LISTEN`)
    }
  }
  // Team credentials exist only in the memory of a process team-env starts, so run again inside it.
  if (mode === 'team' && !flags.inner) {
    // Each service has its own secret set. 'app' goes last so the apps keep their own values where keys repeat.
    const sets = [...picked.services, 'app'].join(',')
    const ok = stream(process.execPath, [TEAM_ENV, 'run', '--set', sets, '--', process.execPath, 'scripts/dev-profile.mjs', ...argv, '--inner'])
    process.exit(ok ? 0 : 1)
  }
  if (mode === 'aws') {
    const env = { ...process.env, NODE_ENV: 'development' }
    delete env.SM_ENV
    if (!stream(process.execPath, ['deploy/load-secrets.mjs'], { env })) fail('could not read the dev secrets. Try --creds keep or --creds offline.')
  }
  if ((mode === 'offline' || mode === 'keep') && !readText(ENV_FILE)) fail('there is no .env.local. Run: npm run setup -- --creds offline')

  const { concurrently } = await import('concurrently').catch(() => fail('packages are not installed. Run: npm run setup'))
  const { out, heap } = commands(picked, mode)
  console.log(`credentials: ${mode}${heap ? `   heap per app: ${heap} MB` : ''}`)
  for (const name of picked.apps) console.log(`${name.padEnd(11)} ${APPS[name].url}`)
  for (const name of picked.services) console.log(`${name.padEnd(11)} ${SERVICES[name].url}`)
  if (picked.services.includes('messaging')) warn('messaging can send real email, SMS and WhatsApp if your credentials include provider keys')

  const { result } = concurrently(out, { prefix: 'name', padPrefix: true, killOthersOn: ['failure', 'success'] })
  await result.then(
    () => process.exit(0),
    () => process.exit(1)
  )
}

await main()

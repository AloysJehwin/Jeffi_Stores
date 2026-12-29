#!/usr/bin/env node
// A clone that fetches file contents only as needed (about a quarter of the download), optionally leaving folders
// out of the checkout. Self-contained, so it can be downloaded and run before there is a clone.
//   node fast-clone.mjs <folder> [--role web|mobile|ai|full] [--ssh] [--branch <name>]
//   node infra/scripts/fast-clone.mjs --here --role <role>      change what an existing clone checks out
import { spawnSync } from 'node:child_process'

const REPO = 'AloysJehwin/Jeffi_Stores'
// Every Next app and service folder stays in every role: the schema load, type check and tests read them all.
const GRAPH = 'graphify-out' // the old common code graph, half of the checkout until it is removed; maps are fetched
const ROLES = {
  web: [GRAPH, 'mobile-service/client', 'ai-gateway-service', 'ocr-service', 'translate-service', 'picture-service', 'voice-service', 'infra/scripts/demo-films'],
  mobile: [GRAPH, 'ai-gateway-service', 'ocr-service', 'translate-service', 'picture-service', 'voice-service', 'infra/scripts/demo-films'],
  ai: [GRAPH, 'mobile-service/client', 'infra/scripts/demo-films'],
  full: [],
}

const argv = process.argv.slice(2)
const value = name => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const folder = argv.find((a, i) => !a.startsWith('--') && !['--role', '--branch'].includes(argv[i - 1]))
const here = argv.includes('--here')
const role = value('role') || 'web'

if (!ROLES[role] || (!here && !folder) || argv.includes('--help')) {
  console.log(`node fast-clone.mjs <folder> [--role ${Object.keys(ROLES).join('|')}] [--ssh] [--branch <name>]
node infra/scripts/fast-clone.mjs --here --role <role>

Left out of the checkout:
${Object.entries(ROLES).map(([name, skipped]) => `  ${name.padEnd(7)} ${skipped.join(', ') || 'nothing'}`).join('\n')}`)
  process.exit(argv.includes('--help') ? 0 : 1)
}

function git(args, cwd) {
  console.log(`$ git ${args.join(' ')}`)
  const result = spawnSync('git', args, { cwd, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status || 1)
}

const patterns = ['/*', ...ROLES[role].map(path => `!/${path}/`)]
const setSparse = cwd =>
  ROLES[role].length ? git(['sparse-checkout', 'set', '--no-cone', ...patterns], cwd) : git(['sparse-checkout', 'disable'], cwd)

if (here) {
  setSparse(process.cwd())
} else {
  const url = argv.includes('--ssh') ? `git@github.com:${REPO}.git` : `https://github.com/${REPO}.git`
  const branch = value('branch') ? ['--branch', value('branch')] : []
  if (!ROLES[role].length) git(['clone', '--filter=blob:none', ...branch, url, folder])
  else {
    git(['clone', '--filter=blob:none', '--no-checkout', ...branch, url, folder])
    setSparse(folder)
    const head = spawnSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: folder, encoding: 'utf8' }).stdout.trim()
    git(['checkout', head], folder)
  }
  console.log(`\nNext:\n  cd ${folder}\n  npm run setup`)
}

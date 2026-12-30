// The new layout: every service in a <name>-service folder, shared code and every supporting file in infra/.
// Each move is one `git mv`; mapPath follows the longest moved prefix, so the order here is only for reading.
export const MOVES = [
  ['ai-platform/paddleocr', 'ocr-service'],
  ['ai-platform/translate', 'translate-service'],
  ['ai-platform/deploy/overlays/razer/host/sd_server.py', 'picture-service/sd_server.py'],
  ['ai-platform/deploy/overlays/razer/host/razer-sd.service', 'picture-service/razer-sd.service'],
  ['ai-platform/deploy', 'infra/deploy/ai-platform'],
  ['ai-platform', 'ai-gateway-service'],
  ['packages', 'infra/shared'],
  ['scripts', 'infra/scripts'],
  ['deploy', 'infra/deploy'],
  ['tests', 'infra/tests'],
  ['docs', 'infra/docs'],
  ['architecture', 'infra/architecture'],
  // admin-service's SQL uses all four extensions; every other folder gets its own file (database.mjs).
  ['database/extensions.sql', 'admin-service/database/extensions.sql'],
  ['database/README.md', 'infra/docs/DATABASE.md'],
  ['vendor', 'infra/vendor'],
  ['oss', 'infra/oss'],
  ['CHANGELOG.md', 'infra/CHANGELOG.md'],
  ['docker-compose.blue.yml', 'infra/compose/docker-compose.blue.yml'],
  ['docker-compose.green.yml', 'infra/compose/docker-compose.green.yml'],
  ['docker-compose.infra.yml', 'infra/compose/docker-compose.infra.yml'],
  ['docker-compose.prod.yml', 'infra/compose/docker-compose.prod.yml'],
  ['tsconfig.json', 'infra/tsconfig.json'],
  ['tsconfig.services.json', 'infra/tsconfig.services.json'],
  ['vitest.config.ts', 'infra/vitest.config.ts'],
  ['vitest.db.config.ts', 'infra/vitest.db.config.ts'],
  ['vitest.integration.config.ts', 'infra/vitest.integration.config.ts'],
  ['playwright.config.ts', 'infra/playwright.config.ts'],
  ['playwright.post-deploy.config.ts', 'infra/playwright.post-deploy.config.ts'],
  ['playwright.ui.config.ts', 'infra/playwright.ui.config.ts'],
  ['.eslintrc.services.cjs', 'infra/.eslintrc.services.cjs'],
]

// Removed, not moved: the old common code map (maps are built by CI per unit).
export const RETIRED = ['graphify-out']

// Agents' plans and settings are not ours to commit: never rewritten, never checked.
export const LEFT_ALONE = ['.claude/']
export const leftAlone = f => LEFT_ALONE.some(p => f.startsWith(p))

// Folders whose files each go to the folder that owns them, so the folder itself goes nowhere. A database/ named
// alone is a service's own folder (each keeps its SQL in one) and stays as it is.
export const DISSOLVED = ['database']

// What stays at the root, and why.
export const KEPT = {
  '.github/': 'GitHub: workflows, templates, CODEOWNERS',
  'README.md, LICENSE, CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md': 'GitHub shows and checks them at the root',
  '.gitignore, .git-blame-ignore-revs, .editorconfig': 'git, GitHub blame and editors read them at the root',
  'package.json, package-lock.json': 'npm workspaces',
  'tsconfig.json': 'only extends infra/tsconfig.json: tsx takes its settings from the folder a script is started in',
  'CLAUDE.md, .claude/': 'Claude',
  '.dockerignore': 'Docker reads it at the root of the build context, which is the repository',
  '.env.example': 'the template of the root .env files that apps and scripts read from the root',
  'certs/': 'running pods mount their certificates at /app/certs and the code reads <root>/certs; moving it needs a coordinated release',
}

const ORDERED = [...MOVES].sort((a, b) => b[0].length - a[0].length)
const UNORDERED = [...MOVES].sort((a, b) => b[1].length - a[1].length)
const under = (p, prefix) => p === prefix || p.startsWith(`${prefix}/`)

// Where an old repo-relative path lives now ('' is the root). Unmoved paths come back as they are.
export function mapPath(p) {
  const hit = ORDERED.find(([from]) => under(p, from))
  return hit ? hit[1] + p.slice(hit[0].length) : p
}

// The old path of a new one: the inverse of mapPath, for files that were moved.
export function unmapPath(p) {
  const hit = UNORDERED.find(([, to]) => under(p, to))
  return hit && mapPath(hit[0] + p.slice(hit[1].length)) === p ? hit[0] + p.slice(hit[1].length) : p
}

// The old top-level names that moved: a token must start with one of them to be a candidate.
export const ROOT_DIRS = [...new Set(MOVES.map(([from]) => from.split('/')[0]))].filter(n => !n.includes('.'))
export const ROOT_FILES = MOVES.map(([from]) => from).filter(f => !f.includes('/') && f.includes('.'))

// Everything a moved folder held, for lists that mean all of it (git's pathspecs): its own destination, then those
// of what moved out of it on its own; a file moved alone is named by its new folder. A dissolved folder's files sit
// in folders such a list names by themselves: nothing.
export function spread(name) {
  if (DISSOLVED.includes(name)) return []
  const isFile = p => /\.[\w-]+$/.test(p.slice(p.lastIndexOf('/') + 1))
  const dests = MOVES.filter(([from]) => under(from, name)).map(([from, to]) => (isFile(from) ? to.slice(0, to.lastIndexOf('/')) : to))
  return [...new Set([mapPath(name), ...dests])]
}

// The order to move in: a nested source before its parent, a destination's parent move first.
export function ordered(moves = MOVES) {
  const inside = (a, b) => a.startsWith(`${b}/`)
  const done = new Set()
  const out = []
  while (out.length < moves.length) {
    const next = moves.find(m => !done.has(m) && moves.every(o => o === m || done.has(o) || !(inside(o[0], m[0]) || inside(m[1], o[1]))))
    if (!next) throw new Error('the moves depend on each other in a circle')
    done.add(next)
    out.push(next)
  }
  return out
}

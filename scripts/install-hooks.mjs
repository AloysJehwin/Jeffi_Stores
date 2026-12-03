#!/usr/bin/env node
// Opt-in git hooks for docs/CODE_STYLE.md; nothing runs this for you.
//   npm run hooks:install              pre-commit + commit-msg, and the graphify-keep merge driver
//   npm run hooks:install -- --remove  take them out again
// Hooks are shared by every worktree of the clone; one without the check script is left to commit as before.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const MARK = '# jeffi-conventions'
const HOOKS = { 'pre-commit': '--staged', 'commit-msg': '--message "$1"' }
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const read = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null)
const remove = process.argv.includes('--remove')

const dir = path.resolve(git('rev-parse', '--git-path', 'hooks'))
fs.mkdirSync(dir, { recursive: true })

for (const [name, args] of Object.entries(HOOKS)) {
  const main = path.join(dir, name)
  const local = `${main}.local`
  if (remove) {
    for (const file of [main, local]) {
      if (read(file)?.includes(MARK)) { fs.rmSync(file); console.log(`removed ${file}`) }
    }
    continue
  }
  // A hook that is already there is never overwritten; one that hands over to <name>.local gets ours there.
  const current = read(main)
  const target = current === null || current.includes(MARK) ? main : current.includes(`${name}.local`) ? local : null
  const command = `node scripts/check-conventions.mjs ${args}`
  if (!target || (read(target) !== null && !read(target).includes(MARK))) {
    console.log(`left ${target ?? main} alone; to include the check, add to it: ${command}`)
    continue
  }
  fs.writeFileSync(target, `#!/bin/sh\n${MARK} (npm run hooks:install)\n[ -f scripts/check-conventions.mjs ] || exit 0\nexec ${command}\n`)
  fs.chmodSync(target, 0o755)
  console.log(`installed ${target}`)
}

if (remove) {
  try { git('config', '--remove-section', 'merge.graphify-keep') } catch { /* not set */ }
} else {
  git('config', 'merge.graphify-keep.name', 'keep ours; rebuild with npm run graphify:update')
  git('config', 'merge.graphify-keep.driver', 'true')
  console.log('merge driver graphify-keep set')
}

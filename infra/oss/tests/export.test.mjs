// infra/oss/export.mjs against throwaway repositories (no network): what it writes works in an assembled workspace,
// which keeps the tools and the list of repos in oss/, not in infra/oss/.
//   node --test infra/oss/tests/export.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const OSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'export-test-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
fs.writeFileSync(path.join(tmp, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[safe]\n\tdirectory = *\n')
fs.writeFileSync(path.join(tmp, 'trufflehog'), '#!/bin/sh\nexit 0\n', { mode: 0o755 }) // the secret scan isn't under test
const env = {
  ...process.env, GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', OSS_ORG_URL: `file://${tmp}/org`,
  TRUFFLEHOG: path.join(tmp, 'trufflehog'), GH_TOKEN: '', GITHUB_TOKEN: '', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '',
}
function run(cwd, cmd, ...args) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')}\n${r.stdout}${r.stderr}`)
  return r.stdout
}

test('an exported repo passes its own checks in an assembled workspace', () => {
  const names = ['workspace', 'translate-service']
  for (const n of names) run(tmp, 'git', 'init', '--quiet', '--bare', `org/${n}.git`)
  run(OSS, process.execPath, 'export.mjs', '--init', '--only', names.join())
  run(tmp, 'git', 'clone', '--quiet', 'org/workspace.git', 'ws')
  run(tmp, 'git', 'clone', '--quiet', 'org/translate-service.git', 'pr')
  const others = JSON.parse(fs.readFileSync(path.join(OSS, 'repos.json'), 'utf8')).repos.filter(r => r.path && !names.includes(r.name))
  const ws = path.join(tmp, 'ws')
  run(ws, process.execPath, 'oss/assemble.mjs', '--place', 'translate-service=../pr', ...others.flatMap(r => ['--skip', r.name]))
  assert.match(run(ws, process.execPath, 'oss/checks.mjs', 'translate-service', 'pr'), /All 2 passed/)
})

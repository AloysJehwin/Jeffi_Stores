// infra/oss/export.mjs against throwaway repositories (no network): what it writes works in an assembled workspace,
// which keeps the tools and the list of repos in oss/, not in infra/oss/, and a repo follows a folder that moved here.
//   node --test infra/oss/tests/export.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const OSS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIST = JSON.parse(fs.readFileSync(path.join(OSS, 'repos.json'), 'utf8'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'export-test-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
fs.writeFileSync(path.join(tmp, 'gitconfig'), '[user]\n\tname = Test\n\temail = test@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[safe]\n\tdirectory = *\n')
fs.writeFileSync(path.join(tmp, 'trufflehog'), '#!/bin/sh\nexit 0\n', { mode: 0o755 }) // the secret scan isn't under test
const env = {
  ...process.env, GIT_CONFIG_GLOBAL: path.join(tmp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
  TRUFFLEHOG: path.join(tmp, 'trufflehog'), GH_TOKEN: '', GITHUB_TOKEN: '', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '',
}
function run(cwd, cmd, ...args) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')}\n${r.stdout}${r.stderr}`)
  return r.stdout
}
// An empty organisation of its own for a test.
function org(name, repos) {
  env.OSS_ORG_URL = `file://${tmp}/${name}`
  for (const r of repos) run(tmp, 'git', 'init', '--quiet', '--bare', `${name}/${r}.git`)
}

test('an exported repo passes the house-rules check in an assembled workspace', () => {
  const names = ['workspace', 'public-api-service']
  org('org', names)
  run(OSS, process.execPath, 'export.mjs', '--init', '--only', names.join())
  run(tmp, 'git', 'clone', '--quiet', 'org/workspace.git', 'ws')
  run(tmp, 'git', 'clone', '--quiet', 'org/public-api-service.git', 'pr')
  const others = LIST.repos.filter(r => r.path && !names.includes(r.name))
  const ws = path.join(tmp, 'ws')
  run(ws, process.execPath, 'oss/assemble.mjs', '--place', 'public-api-service=../pr', ...others.flatMap(r => ['--skip', r.name]))
  run(ws, process.execPath, 'infra/scripts/check-conventions.mjs', '--repo', 'public-api-service')
})

test('a repo follows a folder that moved in the monorepo, and keeps what was contributed there', () => {
  const mono = path.join(tmp, 'mono')
  const put = (f, text) => {
    fs.mkdirSync(path.dirname(path.join(mono, f)), { recursive: true })
    fs.writeFileSync(path.join(mono, f), text)
  }
  // The tool with a list of two repos: the packages in one folder, a script among the workspace's files.
  const list = (oss, scripts, packages) => put(`${oss}/repos.json`, JSON.stringify({
    ...LIST,
    repos: [
      { ...LIST.repos.find(r => r.name === 'workspace'), include: ['package.json', `${scripts}/dev.mjs`] },
      { name: 'packages', path: packages, checks: { pr: [], prebuild: [], build: [] } },
    ],
  }))
  const commit = message => {
    run(mono, 'git', 'add', '-A', '--force')
    run(mono, 'git', 'commit', '--quiet', '-m', message)
  }
  const read = (repo, file) => run(tmp, 'git', '--git-dir', `moved/${repo}.git`, 'show', `main:${file}`)
  const files = repo => run(tmp, 'git', '--git-dir', `moved/${repo}.git`, 'ls-tree', '-r', '--name-only', 'main').split('\n')

  fs.cpSync(OSS, path.join(mono, 'oss'), { recursive: true })
  fs.cpSync(path.join(OSS, '../scripts/lib'), path.join(mono, 'scripts/lib'), { recursive: true })
  list('oss', 'scripts', 'packages')
  put('LICENSE', 'MIT\n')
  put('package.json', '{}\n')
  put('scripts/dev.mjs', '// packages/\n')
  put('packages/changed.ts', "export const at = 'packages'\n")
  put('packages/contributed.ts', 'export const n = 1\n')
  put('packages/gone.ts', 'export {}\n')
  run(mono, 'git', 'init', '--quiet')
  commit('before')
  org('moved', ['workspace', 'packages'])
  run(mono, process.execPath, 'oss/export.mjs', '--init', '--only', 'workspace,packages')

  run(tmp, 'git', 'clone', '--quiet', 'moved/packages.git', 'contributor')
  fs.writeFileSync(path.join(tmp, 'contributor/contributed.ts'), 'export const n = 2\n')
  run(path.join(tmp, 'contributor'), 'git', 'commit', '--quiet', '-am', 'a contribution')
  run(path.join(tmp, 'contributor'), 'git', 'push', '--quiet')

  fs.mkdirSync(path.join(mono, 'infra'))
  for (const [from, to] of [['oss', 'infra/oss'], ['scripts', 'infra/scripts'], ['packages', 'infra/shared']]) run(mono, 'git', 'mv', from, to)
  list('infra/oss', 'infra/scripts', 'infra/shared')
  put('infra/scripts/dev.mjs', '// infra/shared/\n')
  put('infra/shared/changed.ts', "export const at = 'infra/shared'\n")
  fs.rmSync(path.join(mono, 'infra/shared/gone.ts'))
  commit('after')
  run(mono, process.execPath, 'infra/oss/export.mjs', '--only', 'workspace,packages')

  assert.equal(read('packages', 'changed.ts'), "export const at = 'infra/shared'\n")
  assert.equal(read('packages', 'contributed.ts'), 'export const n = 2\n')
  assert.ok(!files('packages').includes('gone.ts'))
  assert.equal(read('workspace', 'infra/scripts/dev.mjs'), '// infra/shared/\n')
  assert.ok(!files('workspace').includes('scripts/dev.mjs'))
})

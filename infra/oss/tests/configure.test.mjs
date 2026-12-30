// infra/oss/configure.mjs with a stand-in for the gh CLI (no network): --only keeps a step to the named repos.
//   node --test infra/oss/tests/configure.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const TOOL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../configure.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'configure-test-'))
const calls = path.join(tmp, 'calls')
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

// Writes down each call. No org repo exists yet; everything else succeeds.
fs.writeFileSync(path.join(tmp, 'gh'), `#!/usr/bin/env node
const call = process.argv.slice(2).join(' ')
require('fs').appendFileSync(${JSON.stringify(calls)}, call + '\\n')
if (/^api repos\\/[^/]+\\/[^/]+$/.test(call)) { console.error('gh: Not Found (HTTP 404)'); process.exit(1) }
console.log('{"id":1}')
`, { mode: 0o755 })

function configure(...args) {
  fs.rmSync(calls, { force: true })
  const res = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${tmp}${path.delimiter}${process.env.PATH}` } })
  return { ...res, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [] }
}

test('--only creates the named repos and leaves the others alone', () => {
  const r = configure('create', '--only', 'ocr-service,translate-service')
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.calls.slice(1), [
    'api repos/Jeffi-ERP/ocr-service', 'api -X POST orgs/Jeffi-ERP/repos --input -',
    'api repos/Jeffi-ERP/translate-service', 'api -X POST orgs/Jeffi-ERP/repos --input -',
  ])
})

test('a wrong or missing name stops before anything is called', () => {
  for (const args of [['create', '--only', 'ocr-servic'], ['protect', '--only']]) {
    const r = configure(...args)
    assert.equal(r.status, 1)
    assert.match(r.stderr, /--only: not in repos\.json/)
    assert.deepEqual(r.calls, [])
  }
})

// The size -> tier rule: apply.sh --tier and server.bicep both read tiers.json. Run: node --test deploy/azure/postgres/apply.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const tier = size => execFileSync('bash', [path.join(dir, 'apply.sh'), '--tier', size], { encoding: 'utf8', stdio: 'pipe' }).trim()

test('each size family gets its compute tier', () => {
  assert.equal(tier('Standard_B2s'), 'Burstable')
  assert.equal(tier('Standard_B1ms'), 'Burstable')
  assert.equal(tier('Standard_D2ds_v5'), 'GeneralPurpose')
  assert.equal(tier('Standard_D4ads_v5'), 'GeneralPurpose')
  assert.equal(tier('Standard_E2ds_v5'), 'MemoryOptimized')
})

test('an unknown or malformed size is refused', () => {
  for (const s of ['Standard_X2', 'standard_d2ds_v5', 'D2ds_v5', 'Standard_']) assert.throws(() => tier(s), s)
})

test('the template takes the tier from the same table', () => {
  const bicep = fs.readFileSync(path.join(dir, 'server.bicep'), 'utf8')
  assert.match(bicep, /var tier = loadJsonContent\('tiers\.json'\)\[substring\(size, 0, 10\)\]/)
  assert.match(bicep, /^\s+tier: tier$/m)
})

test('the default size is not Burstable, which Central India does not offer', () => {
  const size = fs.readFileSync(path.join(dir, 'main.bicep'), 'utf8').match(/^param size string = '([^']+)'/m)?.[1]
  assert.ok(size)
  assert.notEqual(tier(size), 'Burstable')
})

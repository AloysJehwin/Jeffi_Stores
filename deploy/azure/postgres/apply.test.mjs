// The size -> tier rule: apply.sh --tier and server.bicep both read tiers.json; the Azure roots the clients trust;
// max_connections by size; a dry run of apply.sh only reads (a fake az), and --apply stops on a size Azure refuses.
// Run: node --test deploy/azure/postgres/apply.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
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

// Microsoft's root list for Azure TLS (learn.microsoft.com/azure/security/fundamentals/azure-ca-details), SHA-1.
const AZURE_ROOTS = {
  A8985D3A65E5E5C4B2D7D66D40C6DD2FB19C5436: 'DigiCert Global Root CA',
  DF3C24F9BFD666761B268073FE06D1CC8D4F82A4: 'DigiCert Global Root G2',
  '7E04DE896A3E666D00E687D33FFAD93BE83D349E': 'DigiCert Global Root G3',
  '17F3DE5E9F0F19E98EF61F32266E20C407AE30EE': 'DigiCert TLS ECC P384 Root G5',
  A78849DC5D7C758C8CDE399856B3AAD0B2A57135: 'DigiCert TLS RSA4096 Root G5',
  '999A64C37FF47D9FAB95F14769891460EEC4C3C5': 'Microsoft ECC Root Certificate Authority 2017',
  '73A5E64A3BFF8316FF0EDCCC618A906E4EAE4D74': 'Microsoft RSA Root Certificate Authority 2017',
}

test('the clients trust exactly Azure\'s root CAs, as self-signed CAs', () => {
  const pem = fs.readFileSync(path.join(dir, '../../k8s/overlays/azure/azure-db-roots.crt'), 'utf8')
  const certs = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g).map(c => new crypto.X509Certificate(c))
  assert.deepEqual(certs.map(c => c.fingerprint.replace(/:/g, '')).sort(), Object.keys(AZURE_ROOTS).sort())
  for (const c of certs) assert.ok(c.ca && c.checkIssued(c), c.subject)
  assert.equal(pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g, '').trim(), '')
})

const FAKE_AZ = `#!/bin/sh
printf 'az %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account set"*) ;;
  ("account show"*) echo 'subscription	id	operator' ;;
  ("group show"*) echo centralindia ;;
  (*"subnet show"*) echo Microsoft.DBforPostgreSQL/flexibleServers ;;
  (*"private-dns link vnet list"*) echo link ;;
  ("provider show"*) echo Registered ;;
  (*list-skus*) echo '[{"name":"FlexibleServerCapabilities","supportedFeatures":[{"name":"OfferRestricted","status":"Disabled"}],"supportedServerEditions":[{"name":"Burstable","supportedServerSkus":[{"name":"Standard_B2s","supportedZones":["1","2","3"]}]},{"name":"GeneralPurpose","supportedServerSkus":[{"name":"Standard_D2ds_v5","supportedZones":["1","2","3"]}]}]}]' ;;
  (*"flexible-server show"*) exit 3 ;;
  (*what-if*) for a in "$@"; do case $a in (@*) cat "\${a#@}" >> "$FAKE_LOG" ;; esac; done ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`

test('max_connections follows the size\'s memory, as Microsoft\'s limits table', () => {
  const conns = size => execFileSync('bash', [path.join(dir, 'apply.sh'), '--connections', size], { encoding: 'utf8', stdio: 'pipe' }).trim()
  for (const [size, n] of [['Standard_B1ms', '50'], ['Standard_B2s', '429'], ['Standard_B12ms', '5000'], ['Standard_D2ds_v5', '859'],
    ['Standard_D4ads_v6', '1718'], ['Standard_D8ds_v5', '3437'], ['Standard_D16ds_v5', '5000'], ['Standard_E2ds_v5', '1718']]) assert.equal(conns(size), n, size)
})

test('a dry run changes nothing and hands what-if the alerts and connections; --apply stops on a refused size', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-apply-'))
  try {
    fs.mkdirSync(path.join(tmp, 'bin'))
    fs.writeFileSync(path.join(tmp, 'bin', 'az'), FAKE_AZ, { mode: 0o755 })
    const log = path.join(tmp, 'log')
    const run = (env, args = []) => execFileSync('bash', [path.join(dir, 'apply.sh'), ...args], {
      encoding: 'utf8', stdio: 'pipe',
      env: { PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, HOME: tmp, FAKE_LOG: log, ...env },
    })
    const out = run({ PG_ALERT_EMAILS: ' ops@example.com, ,dev@example.org' }, ['--rotate-admin'])
    assert.match(out, /Standard_D2ds_v5: listed, zones 1,2,3/)
    assert.match(out, /Dry run: nothing created or stored/)
    assert.throws(() => run({ PG_SIZE: 'Standard_B2s' }, ['--apply']), /Stopped: Standard_B2s is not offered in centralindia/)
    assert.throws(() => run({ PG_ZONE: '1' }), /no zone, no high availability/)
    assert.throws(() => run({ PG_ALERT_EMAILS: 'ops@example' }), /not a mail address/)
    const lines = fs.readFileSync(log, 'utf8').split('\n')
    assert.deepEqual(lines.filter(l => /secret (set|show)|deployment group create|provider register/.test(l)), [])
    const params = JSON.parse(lines.find(l => l.startsWith('{')))
    assert.deepEqual(params.parameters.alertEmails.value, ['ops@example.com', 'dev@example.org'])
    assert.equal(params.parameters.maxConnections.value, 859)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

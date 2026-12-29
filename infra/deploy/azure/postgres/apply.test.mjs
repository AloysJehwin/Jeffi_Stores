// The size -> tier rule: apply.sh --tier and server.bicep both read tiers.json; the Azure roots the clients trust;
// max_connections by size; a dry run of apply.sh only reads (a fake az), and --apply stops on a size Azure refuses.
// Run: node --test infra/deploy/azure/postgres/apply.test.mjs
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

// A server in another region (apply.sh PG_LOCATION), the core's tailnet routes (route.sh), removing a server
// (retire.sh) and resizing the core (../core-resize.sh): dry runs against a fake az that logs every call.
const fakeRun = (script, fake, env = {}, args = [], more = {}) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-region-'))
  fs.mkdirSync(path.join(tmp, 'bin'))
  for (const [bin, body] of Object.entries({ az: fake, ...more })) fs.writeFileSync(path.join(tmp, 'bin', bin), body, { mode: 0o755 })
  const log = path.join(tmp, 'log')
  fs.writeFileSync(log, '')
  let out = '', err = null
  try {
    out = execFileSync('bash', [script, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, HOME: tmp, FAKE_LOG: log, ...env },
    })
  } catch (e) {
    err = e
    out = `${e.stdout}${e.stderr}`
  }
  const calls = fs.readFileSync(log, 'utf8')
  fs.rmSync(tmp, { recursive: true, force: true })
  return { out, err, calls }
}
const CHANGES = /deployment group create|secret set|provider register| delete|vm resize|tailscale set/

const FAKE_AZ_REGION = `#!/bin/sh
printf 'az %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account set"*) ;;
  ("account show"*) echo 'subscription	id	operator' ;;
  ("group show"*) echo centralindia ;;
  (*"subnet show"*) echo Microsoft.DBforPostgreSQL/flexibleServers ;;
  (*"vnet show"*"-n jeffi-prod-vnet"*) echo 10.60.0.0/16 ;;
  (*"vnet show"*) [ -n "$FAKE_RVNET" ] && echo "$FAKE_RVNET" || exit 3 ;;
  (*"private-dns link vnet list"*) echo link ;;
  (*"keyvault secret show"*) echo 'ERROR: (SecretNotFound) not there' >&2; exit 1 ;;
  ("provider show"*) echo Registered ;;
  (*list-skus*) echo '[{"supportedServerEditions":[{"name":"GeneralPurpose","supportedServerSkus":[{"name":"Standard_D2ds_v5","supportedZones":[]}]}]}]' ;;
  (*"flexible-server show"*) [ -n "$FAKE_SERVER" ] && printf '%s\\n' "$FAKE_SERVER" | tr '\\t' '\\n' || exit 3 ;;
  (*what-if*) for a in "$@"; do case $a in (@*) cat "\${a#@}" >> "$FAKE_LOG" ;; esac; done ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`
const apply = path.join(dir, 'apply.sh')
const paramsOf = calls => JSON.parse(calls.split('\n').find(l => l.startsWith('{'))).parameters

test('the VNet abroad: its postgres subnet is the third /24, as region-net.bicep takes it, and clear of the core', () => {
  const sub = (...a) => execFileSync('bash', [apply, '--subnet', ...a], { encoding: 'utf8', stdio: 'pipe' }).trim()
  assert.equal(sub('10.61.0.0/16'), '10.61.2.0/24')
  assert.equal(sub('10.62.4.0/22'), '10.62.6.0/24')
  for (const bad of ['10.61.0.0/23', '8.8.0.0/16', '10.61.0.1/16', 'x']) assert.throws(() => sub(bad), bad)
  assert.throws(() => sub('10.60.128.0/17', '10.60.0.0/16'), /overlaps the core VNet/)
  assert.match(fs.readFileSync(path.join(dir, 'main.bicep'), 'utf8'), /cidrSubnet\(remoteVnetCidr, 24, 2\)/)
})

test('a server abroad: what-if gets the region, the VNet range and the name; nothing changes in a dry run', () => {
  const r = fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'uaenorth', PG_VNET_CIDR: '10.61.0.0/16' })
  assert.equal(r.err, null, r.out)
  assert.match(r.out, /VNet jeffi-prod-uaenorth-vnet \(uaenorth\): 10\.61\.0\.0\/16, postgres subnet 10\.61\.2\.0\/24/)
  assert.match(r.out, /route\.sh --add after the deployment/)
  const p = paramsOf(r.calls)
  assert.equal(p.location.value, 'uaenorth')
  assert.equal(p.remoteVnetCidr.value, '10.61.0.0/16')
  assert.equal(p.serverName.value, 'jeffi-prod-pg')
  assert.doesNotMatch(r.calls, CHANGES)
  const home = fakeRun(apply, FAKE_AZ_REGION)
  assert.equal(home.err, null, home.out)
  assert.equal(paramsOf(home.calls).location.value, 'centralindia')
  assert.equal(paramsOf(home.calls).remoteVnetCidr.value, '')
})

test('a server abroad is refused without a range, with a range at home, over the core\'s range, or where it runs elsewhere', () => {
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'uaenorth' }).out, /PG_VNET_CIDR names the range/)
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_VNET_CIDR: '10.61.0.0/16' }).out, /set PG_LOCATION too/)
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'uaenorth', PG_VNET_CIDR: '10.60.0.0/16' }).out, /overlaps the core VNet/)
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'uaenorth', PG_VNET_CIDR: '10.61.0.0/16', FAKE_RVNET: '10.70.0.0/16' }).out, /exists with 10\.70\.0\.0\/16/)
  const moved = fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'uaenorth', PG_VNET_CIDR: '10.61.0.0/16', FAKE_SERVER: 'Ready\tStandard_D2ds_v5\t16\tCentral India' })
  assert.match(moved.out, /runs in centralindia, not uaenorth: a server cannot move/)
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_LOCATION: 'UAE North' }).out, /PG_LOCATION is a region's name/)
  assert.match(fakeRun(apply, FAKE_AZ_REGION, { PG_SERVER_NAME: 'jeffi-prod-pg-probe' }, ['--rotate-admin']).out, /--rotate-admin is for jeffi-prod-pg/)
  const probe = fakeRun(apply, FAKE_AZ_REGION, { PG_SERVER_NAME: 'jeffi-prod-pg-probe' })
  assert.match(probe.out, /jeffi-prod-pg-probe is a probe/)
  assert.equal(paramsOf(probe.calls).serverName.value, 'jeffi-prod-pg-probe')
})

const FAKE_AZ_ROUTES = `#!/bin/sh
printf 'az %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account set"*) ;;
  (*"run-command invoke"*)
    s=; prev=; for a in "$@"; do [ "$prev" = --scripts ] && s=$a; prev=$a; done
    r=$(printf '%s\\n' "$s" | sed -n "s/^tailscale set --advertise-routes='\\(.*\\)'$/\\1/p")
    printf 'Enable succeeded: \\n[stdout]\\nroutes=%s\\n\\n[stderr]\\n' "\${r:-$FAKE_ROUTES}" ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`
const route = path.join(dir, 'route.sh')

test('route.sh adds or removes one subnet and keeps the others; a dry run only reads', () => {
  const env = { FAKE_ROUTES: '10.60.2.0/24,168.63.129.16/32' }
  const add = fakeRun(route, FAKE_AZ_ROUTES, env, ['--add', '10.61.2.0/24'])
  assert.equal(add.err, null, add.out)
  assert.match(add.out, /advertises: 10\.60\.2\.0\/24,168\.63\.129\.16\/32/)
  assert.match(add.out, /after --add 10\.61\.2\.0\/24: 10\.60\.2\.0\/24,168\.63\.129\.16\/32,10\.61\.2\.0\/24/)
  assert.match(add.out, /Dry run: the routes are unchanged/)
  assert.doesNotMatch(add.calls, CHANGES)
  const back = fakeRun(route, FAKE_AZ_ROUTES, { FAKE_ROUTES: '10.60.2.0/24,168.63.129.16/32,10.61.2.0/24' }, ['--remove', '10.61.2.0/24'])
  assert.match(back.out, /after --remove 10\.61\.2\.0\/24: 10\.60\.2\.0\/24,168\.63\.129\.16\/32$/m)
  assert.match(fakeRun(route, FAKE_AZ_ROUTES, env, ['--add', '10.60.2.0/24']).out, /nothing to add/)
  assert.match(fakeRun(route, FAKE_AZ_ROUTES, { FAKE_ROUTES: '10.61.2.0/24' }, ['--remove', '10.61.2.0/24']).out, /advertising nothing/)
  assert.match(fakeRun(route, FAKE_AZ_ROUTES, { FAKE_ROUTES: '' }, ['--add', '10.61.2.0/24']).out, /could not read the routes/)
  assert.match(fakeRun(route, FAKE_AZ_ROUTES, env, ['--add', '10.61.0.0/16']).out, /\/24 or smaller/)
  const noTty = fakeRun(route, FAKE_AZ_ROUTES, env, ['--add', '10.61.2.0/24', '--apply'])
  assert.match(noTty.out, /needs a terminal/)
  assert.doesNotMatch(noTty.calls, CHANGES)
})

const SERVER_ID = '/subscriptions/s/resourceGroups/jeffi-prod-cin/providers/Microsoft.DBforPostgreSQL/flexibleServers/jeffi-prod-pg'
const FAKE_AZ_RETIRE = `#!/bin/sh
printf 'az %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account set"*) ;;
  ("group show"*) echo centralindia ;;
  (*"flexible-server show"*"[[id"*) [ -n "$FAKE_SERVER" ] && printf '%s\\n' "$FAKE_SERVER" || exit 3 ;;
  (*"flexible-server show"*) [ -n "$FAKE_SERVER" ] && printf '%s\\n' "$FAKE_SERVER" | tr '\\t' '\\n' || exit 3 ;;
  (*"keyvault secret show"*) [ -n "$FAKE_TARGET" ] && echo "$FAKE_TARGET" || { echo 'ERROR: (SecretNotFound)' >&2; exit 1; } ;;
  (*"vnet show"*"--query name"*) [ "$FAKE_RVNET_GONE" = 1 ] && exit 3 || echo jeffi-prod-uaenorth-vnet ;;
  (*"vnet show"*) echo 10.61.2.0/24 ;;
  ("lock list"*) echo '[{"id":"${SERVER_ID}/providers/Microsoft.Authorization/locks/jeffi-prod-pg-no-delete"},{"id":"/subscriptions/s/resourceGroups/jeffi-prod-cin/providers/Microsoft.Authorization/locks/rg-lock"}]' ;;
  ("monitor metrics alert list"*) echo '[{"name":"jeffi-prod-pg-down","scopes":["${SERVER_ID.toLowerCase()}"]},{"name":"other","scopes":["/x"]}]' ;;
  ("monitor action-group show"*) [ "$FAKE_GROUP_GONE" = 1 ] && exit 3 || echo jeffi-prod-pg-alerts ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`
const retire = path.join(dir, 'retire.sh')
const ABROAD = `${SERVER_ID}\tReady\tStandard_D2ds_v5\tUAE North\t/subscriptions/s/resourceGroups/jeffi-prod-cin/providers/Microsoft.Network/virtualNetworks/jeffi-prod-uaenorth-vnet/subnets/postgres`

test('retire.sh refuses the server the services use and lists, without removing, what goes with another', () => {
  const live = fakeRun(retire, FAKE_AZ_RETIRE, { FAKE_SERVER: ABROAD, FAKE_TARGET: 'managed' })
  assert.match(live.out, /the services use jeffi-prod-pg \(managed\): .*back\.sh first/)
  const r = fakeRun(retire, FAKE_AZ_RETIRE, { FAKE_SERVER: ABROAD, FAKE_TARGET: 'pod' })
  assert.equal(r.err, null, r.out)
  for (const line of [/lock jeffi-prod-pg-no-delete/, /server jeffi-prod-pg and its databases/, /alert rule jeffi-prod-pg-down/,
    /action group jeffi-prod-pg-alerts/, /peering jeffi-prod-vnet\/to-jeffi-prod-uaenorth-vnet, the DNS link jeffi-prod-uaenorth-vnet/,
    /route\.sh --remove 10\.61\.2\.0\/24/, /Dry run: nothing removed/]) assert.match(r.out, line)
  assert.doesNotMatch(r.out, /rg-lock|alert rule other/)
  assert.doesNotMatch(r.calls, CHANGES)
  const noTty = fakeRun(retire, FAKE_AZ_RETIRE, { FAKE_SERVER: ABROAD, FAKE_TARGET: 'pod' }, ['--apply'])
  assert.match(noTty.out, /needs a terminal/)
  assert.doesNotMatch(noTty.calls, CHANGES)
})

test('retire.sh: a probe at home has no network to remove; a server gone already leaves only its VNet', () => {
  const probe = fakeRun(retire, FAKE_AZ_RETIRE, { PG_SERVER_NAME: 'jeffi-prod-pg-probe',
    FAKE_SERVER: `${SERVER_ID}-probe\tReady\tStandard_D2ds_v5\tCentral India\t/subscriptions/s/resourceGroups/jeffi-prod-cin/providers/Microsoft.Network/virtualNetworks/jeffi-prod-vnet/subnets/postgres` })
  assert.equal(probe.err, null, probe.out)
  assert.doesNotMatch(probe.out, /peering|VNet/)
  assert.doesNotMatch(probe.calls, /keyvault/)
  const gone = fakeRun(retire, FAKE_AZ_RETIRE, { PG_LOCATION: 'uaenorth' })
  assert.match(gone.out, /not there/)
  assert.match(gone.out, /peering jeffi-prod-vnet\/to-jeffi-prod-uaenorth-vnet/)
  assert.doesNotMatch(gone.out, /server jeffi-prod-pg and/)
  const left = fakeRun(retire, FAKE_AZ_RETIRE, { PG_LOCATION: 'uaenorth', FAKE_RVNET_GONE: '1' })
  assert.match(left.out, /Would remove\n  action group jeffi-prod-pg-alerts\nDry run/)
  assert.match(fakeRun(retire, FAKE_AZ_RETIRE, { PG_LOCATION: 'uaenorth', FAKE_RVNET_GONE: '1', FAKE_GROUP_GONE: '1' }).out, /nothing: jeffi-prod-pg and its network are gone/)
})

// As Central India answers: no zonal VM of these sizes for this subscription; a regional one is fine.
const ZONAL = [{ type: 'Zone', reasonCode: 'NotAvailableForSubscription', restrictionInfo: { zones: ['1', '2', '3'], locations: ['CentralIndia'] } }]
const sku = (name, family, vcpus, gb, restrictions = ZONAL) => ({ name, family, restrictions, capabilities: [{ name: 'vCPUs', value: String(vcpus) }, { name: 'MemoryGB', value: String(gb) },
  { name: 'PremiumIO', value: 'True' }, { name: 'MaxDataDiskCount', value: '8' }, { name: 'AcceleratedNetworkingEnabled', value: 'True' }] })
// A week of 5-minute points: the average CPU, the 5-minute peaks (5% of them at peak95) and the least free memory.
const week = (avg, peak, peak95, freeGb) => JSON.stringify({ value: [
  { name: { value: 'Percentage CPU' }, timeseries: [{ data: Array.from({ length: 2016 }, (_, i) => ({ average: avg, maximum: i % 20 === 0 ? peak95 : peak })) }] },
  { name: { value: 'Available Memory Bytes' }, timeseries: [{ data: Array.from({ length: 2016 }, (_, i) => ({ minimum: i === 7 ? 0 : freeGb * 1024 ** 3 })) }] },
] })
const FAKE_AZ_CORE = `#!/bin/sh
printf 'az %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account set"*) ;;
  ("vm show -d"*"[[id"*) printf 'VMID\\tStandard_E4ps_v6\\tcentralindia\\tVM running\\tNICID\\t%s\\n' "\${FAKE_ZONE:-None}" ;;
  ("vm show -d"*"[id"*) printf 'VMID\\nStandard_E4ps_v6\\ncentralindia\\nVM running\\nNICID\\n' ;;
  ("vm show"*dataDisks*) echo 1 ;;
  ("vm list-vm-resize-options"*) printf 'Standard_E2ps_v6\\nStandard_D4ps_v6\\nStandard_E4ps_v6\\nStandard_D2ps_v6\\n' ;;
  ("network nic show"*) echo true ;;
  ("vm list-skus"*) echo '${JSON.stringify([sku('Standard_E4ps_v6', 'standardEPSv6Family', 4, 32), sku('Standard_E2ps_v6', 'standardEPSv6Family', 2, 16), sku('Standard_D4ps_v6', 'standardDPSv6Family', 4, 16),
    sku('Standard_D2ps_v6', 'standardDPSv6Family', 2, 8, [{ type: 'Location', reasonCode: 'NotAvailableForSubscription', restrictionInfo: { locations: ['CentralIndia'] } }])])}' ;;
  ("vm list-usage"*) echo '[{"name":{"value":"standardEPSv6Family"},"currentValue":4,"limit":360},{"name":{"value":"standardDPSv6Family"},"currentValue":0,"limit":360},{"name":{"value":"cores"},"currentValue":4,"limit":85}]' ;;
  ("monitor metrics list"*) cat "$FAKE_METRICS" ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`
// The pods on the core: a kubectl that answers with FAKE_PODS, or can't reach the cluster.
const FAKE_KUBECTL = `#!/bin/sh
printf 'kubectl %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  (*"get pods -A --field-selector spec.nodeName=core -o json") [ -n "$FAKE_PODS" ] || { echo 'Unable to connect to the server: dial tcp: i/o timeout' >&2; exit 1; }; cat "$FAKE_PODS" ;;
  (*) echo "not expected: $*" >&2; exit 1 ;;
esac
`
const pod = (name, cpu, memory, kind = 'ReplicaSet', phase = 'Running') => ({ metadata: { name, ownerReferences: [{ kind }] },
  spec: { containers: [{ resources: { requests: { cpu, memory } } }] }, status: { phase } })
// Today's requests on the core (the database pod's among them); a cron Job's pod and a finished one don't count.
const PODS_TODAY = JSON.stringify({ items: [pod('apps', '1430m', '6368Mi'), pod('flagship-postgres-0', '500m', '3Gi', 'StatefulSet'),
  pod('system', '270m', '300Mi', 'DaemonSet'), pod('monitoring', '160m', '1136Mi'), pod('cron-x-1', '10m', '48Mi', 'Job')] })
const PODS_LIGHTER = JSON.stringify({ items: [pod('apps', '1.2', '6Gi'), pod('system', '200m', '300M', 'DaemonSet'), pod('done', '2', '8Gi', 'ReplicaSet', 'Succeeded')] })
const resize = path.join(dir, '..', 'core-resize.sh')

test('core-resize.sh: half the core is refused while the load of today is on it, and fits once it is lighter; a zonal restriction bars only a zonal VM; the pods\' requests must fit too', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'core-resize-'))
  try {
    const today = path.join(tmp, 'today.json'), lighter = path.join(tmp, 'lighter.json')
    const podsToday = path.join(tmp, 'pods-today.json'), podsLighter = path.join(tmp, 'pods-lighter.json')
    fs.writeFileSync(today, week(28.7, 60, 93, 17.2))
    fs.writeFileSync(lighter, week(20, 30, 45, 21))
    fs.writeFileSync(podsToday, PODS_TODAY)
    fs.writeFileSync(podsLighter, PODS_LIGHTER)
    const core = (env, args) => fakeRun(resize, FAKE_AZ_CORE, env, args, { kubectl: FAKE_KUBECTL })
    const half = core({ FAKE_METRICS: today, FAKE_PODS: podsToday }, ['Standard_E2ps_v6'])
    assert.match(half.out, /average 1\.15 vCPU \(limit 1\.0\), 95th percentile of the 5-minute peaks 3\.72 vCPU \(limit 2\)/)
    assert.match(half.out, /memory in use at its peak: 14\.8 GB \(limit 13\.6/)
    assert.match(half.out, /requests of the pods on it: 2360m CPU, 10876 MiB \(limit 1600m, 13107 MiB: 80% of 2 vCPU, 16 GB\)/)
    assert.match(half.out, /MISFIT: requests: 2360m CPU > 80% of 2 vCPU/)
    assert.match(half.out, /Stopped: Standard_E2ps_v6 does not carry the load/)
    assert.match(half.calls, /kubectl --kubeconfig \S+\/\.kube\/jeffi-azure\.yaml --request-timeout=30s get pods/)
    const d4 = core({ FAKE_METRICS: today, FAKE_PODS: podsToday }, ['Standard_D4ps_v6'])
    assert.match(d4.out, /MISFIT: memory: 14\.8 GB in use > 85% of 16 GB/)
    assert.doesNotMatch(d4.out, /MISFIT: (average|CPU|requests)/)
    const later = core({ FAKE_METRICS: lighter, FAKE_PODS: podsLighter }, ['Standard_E2ps_v6'])
    assert.equal(later.err, null, later.out)
    assert.match(later.out, /requests of the pods on it: 1400m CPU, 6430 MiB/)
    assert.match(later.out, /fits\n.*way back: bash infra\/deploy\/azure\/core-resize\.sh Standard_E4ps_v6 --apply/)
    assert.match(later.out, /Dry run: nothing changed/)
    assert.doesNotMatch(later.out, /restricted/)
    const empty = path.join(tmp, 'pods-none.json')
    fs.writeFileSync(empty, '{"items": []}')
    assert.match(core({ FAKE_METRICS: lighter, FAKE_PODS: empty }, ['Standard_E2ps_v6']).out, /MISFIT: no pods on node core \(K8S_NODE\)/)
    const unread = core({ FAKE_METRICS: lighter }, ['Standard_E2ps_v6'])
    assert.match(unread.out, /MISFIT: the pods' requests unread \(kubectl: Unable to connect to the server: dial tcp: i\/o timeout\)\n[\s\S]*Stopped/)
    const zonal = core({ FAKE_METRICS: lighter, FAKE_PODS: podsLighter, FAKE_ZONE: '1' }, ['Standard_E2ps_v6'])
    assert.match(zonal.out, /MISFIT: restricted for this subscription \(NotAvailableForSubscription, zone 1\)/)
    assert.match(core({ FAKE_METRICS: lighter, FAKE_PODS: podsLighter }, ['Standard_D2ps_v6']).out, /MISFIT: restricted for this subscription \(NotAvailableForSubscription\)/)
    const forced = core({ FAKE_METRICS: today, FAKE_PODS: podsToday, FORCE: '1' }, ['Standard_E2ps_v6', '--apply'])
    assert.match(forced.out, /FORCE=1: going on[\s\S]*needs a terminal/)
    assert.match(core({ FAKE_METRICS: today }, ['Standard_B2ps_v2']).out, /not offered as a resize/)
    assert.match(core({ FAKE_METRICS: today }, ['Standard_E4ps_v6']).out, /already Standard_E4ps_v6/)
    for (const r of [half, d4, later, unread, forced]) assert.doesNotMatch(r.calls, CHANGES)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

// The flagship target switch (target.sh) and what lib.sh builds from it: connection strings and SCRAM verifiers.
// A fake az on PATH stands in for Key Vault. Run: node --test infra/deploy/k8s/db/target.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const target = path.join(dir, 'target.sh')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'db-target-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
fs.mkdirSync(path.join(tmp, 'bin'))
fs.writeFileSync(path.join(tmp, 'bin', 'az'), `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_AZ_LOG"
[ -z "$FAKE_AZ_ERR" ] || printf '%s\\n' "$FAKE_AZ_ERR" >&2
[ -z "$FAKE_AZ_OUT" ] || printf '%s\\n' "$FAKE_AZ_OUT"
exit "\${FAKE_AZ_RC:-0}"
`, { mode: 0o755 })

let n = 0
const bash = (script, env = {}, ...args) => {
  const log = path.join(tmp, `az-${++n}.log`)
  const r = spawnSync('bash', ['-c', script, '_', ...args], {
    encoding: 'utf8',
    env: { PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, HOME: tmp, TMPDIR: tmp, FAKE_AZ_LOG: log, ...env },
  })
  return { ...r, out: r.stdout.trim(), az: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' }
}
const resolve = env => bash(`source "${target}"; flagship_db_target`, env)

test('FLAGSHIP_DB wins and the vault is not asked', () => {
  for (const v of ['pod', 'managed']) {
    const r = resolve({ FLAGSHIP_DB: v, FAKE_AZ_OUT: v === 'pod' ? 'managed' : 'pod' })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.out, v)
    assert.equal(r.az, '')
  }
})

test('without FLAGSHIP_DB the vault secret decides', () => {
  const r = resolve({ FAKE_AZ_OUT: 'managed' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.out, 'managed')
  assert.match(r.az, /keyvault secret show --vault-name jeffi-prod-kv --name flagship-db-target/)
  assert.match(resolve({ FAKE_AZ_OUT: 'pod', AZ_KEY_VAULT: 'other-kv' }).az, /--vault-name other-kv /)
  assert.equal(resolve({ FAKE_AZ_OUT: '  pod  ' }).out, 'pod')
})

test('no secret in the vault means the pod', () => {
  const r = resolve({ FAKE_AZ_RC: '3', FAKE_AZ_ERR: 'ERROR: (SecretNotFound) A secret with (name/id) flagship-db-target was not found in this key vault.' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.out, 'pod')
})

test('a vault that cannot be read is an error, never a silent pod', () => {
  const r = resolve({ FAKE_AZ_RC: '1', FAKE_AZ_ERR: 'ERROR: (Forbidden) The user does not have secrets get permission.' })
  assert.notEqual(r.status, 0)
  assert.equal(r.out, '')
  assert.match(r.stderr, /Forbidden/)
  assert.match(r.stderr, /FLAGSHIP_DB=pod or managed/)
})

test('anything but pod or managed is refused', () => {
  for (const env of [{ FLAGSHIP_DB: 'Managed' }, { FLAGSHIP_DB: 'rds' }, { FAKE_AZ_OUT: 'yes' }, { FAKE_AZ_OUT: '' }]) {
    const r = resolve(env)
    assert.notEqual(r.status, 0, JSON.stringify(env))
    assert.equal(r.out, '')
  }
})

test('each target has its host', () => {
  const host = v => bash(`source "${target}"; flagship_db_host "$1"`, {}, v)
  assert.equal(host('pod').out, 'flagship-postgres.jeffi.svc.cluster.local')
  assert.equal(host('managed').out, 'jeffi-prod-pg.postgres.database.azure.com')
  assert.notEqual(host('aws').status, 0)
})

// lib.sh functions, cut out of the file: sourcing all of it would parse arguments and set traps.
const lib = fs.readFileSync(path.join(dir, 'lib.sh'), 'utf8')
const fn = name => {
  const m = lib.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, 'm'))
  assert.ok(m, name)
  return m[0]
}

test('the connection strings follow the target', () => {
  const conn = env => bash(`${fn('az_conninfo')}${fn('az_url')}az_conninfo; echo; az_url app_user jeffi_stores`, { AZ_PG_ROOTS: '/r/azure-db-roots.crt', AZ_PG_APP: 'jeffi-release', ...env }).out.split('\n')
  assert.deepEqual(conn({ FLAGSHIP_DB: 'pod', PG_ADDR: '127.0.0.1', AZ_PG_PORT: '15433', AZ_PG_SSLMODE: 'disable' }), [
    'host=127.0.0.1 port=15433 sslmode=disable',
    'postgresql://app_user@127.0.0.1:15433/jeffi_stores?sslmode=disable',
  ])
  const managed = { FLAGSHIP_DB: 'managed', PG_ADDR: 'jeffi-prod-pg.postgres.database.azure.com', AZ_PG_PORT: '5432', AZ_PG_SSLMODE: 'verify-full' }
  assert.deepEqual(conn(managed), [
    "host=jeffi-prod-pg.postgres.database.azure.com port=5432 sslmode=verify-full sslrootcert='/r/azure-db-roots.crt' application_name=jeffi-release",
    'postgresql://app_user@jeffi-prod-pg.postgres.database.azure.com:5432/jeffi_stores?sslmode=verify-full&sslrootcert=/r/azure-db-roots.crt&application_name=jeffi-release',
  ])
  assert.deepEqual(conn({ ...managed, AZ_PG_HOSTADDR: '10.60.2.4' }), [
    "host=jeffi-prod-pg.postgres.database.azure.com port=5432 sslmode=verify-full sslrootcert='/r/azure-db-roots.crt' application_name=jeffi-release hostaddr=10.60.2.4",
    'postgresql://app_user@jeffi-prod-pg.postgres.database.azure.com:5432/jeffi_stores?sslmode=verify-full&sslrootcert=/r/azure-db-roots.crt&application_name=jeffi-release&hostaddr=10.60.2.4',
  ])
})

const hmac = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest()
const scramKeys = (pw, salt, i) => {
  const salted = crypto.pbkdf2Sync(pw, salt, i, 32, 'sha256')
  const clientKey = hmac(salted, 'Client Key')
  return { clientKey, stored: crypto.createHash('sha256').update(clientKey).digest(), server: hmac(salted, 'Server Key') }
}

test('the SCRAM math matches RFC 7677', () => {
  const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64')
  const auth = 'n=user,r=rOprNGfwEbeRWgbNEkqO,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0'
  const k = scramKeys('pencil', salt, 4096)
  const signature = hmac(k.stored, auth)
  const proof = Buffer.from(k.clientKey.map((b, i) => b ^ signature[i]))
  assert.equal(proof.toString('base64'), 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=')
  assert.equal(hmac(k.server, auth).toString('base64'), '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=')
})

test('scram_verifier stores what a login with that password proves', () => {
  const pw = path.join(tmp, 'pw')
  fs.writeFileSync(pw, 'Abc123xyz\n', { mode: 0o600 })
  const r = bash(`${fn('scram_verifier')}scram_verifier "$1"`, {}, pw)
  assert.equal(r.status, 0, r.stderr)
  const m = r.out.match(/^SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)$/)
  assert.ok(m, r.out)
  assert.equal(m[1], '4096')
  assert.equal(Buffer.from(m[2], 'base64').length, 16)
  const k = scramKeys('Abc123xyz', Buffer.from(m[2], 'base64'), 4096)
  assert.equal(m[3], k.stored.toString('base64'))
  assert.equal(m[4], k.server.toString('base64'))
  fs.writeFileSync(pw, 'has space\n')
  assert.notEqual(bash(`${fn('scram_verifier')}scram_verifier "$1"`, {}, pw).status, 0)
})

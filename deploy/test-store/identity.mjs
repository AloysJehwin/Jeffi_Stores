#!/usr/bin/env node
// The Razer box's own token issuer for the test store: a key that stays on the box signs one-hour tokens for AWS STS
// and Microsoft Entra, which trust its public half (aws.yaml, azure.bicep). The box so holds no cloud keys.
//   identity.mjs documents <dir>   writes openid-configuration and jwks (public; cloud.sh publishes them)
//   identity.mjs serve             keeps fresh tokens in /tokens/aws and /tokens/azure
// Env: ISSUER (https://<CDN>), SUBJECT, KEY_FILE.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { ISSUER, SUBJECT = 'jeffi-test-store', KEY_FILE = '/identity/key.pem', TOKEN_DIR = '/tokens' } = process.env
if (!/^https:\/\/[a-z0-9.-]+$/.test(ISSUER || '')) throw new Error('ISSUER must be https://<host>')
const AUDIENCES = { aws: 'sts.amazonaws.com', azure: 'api://AzureADTokenExchange' }
const TTL = 3600

const key = createPrivateKey(readFileSync(KEY_FILE))
const { n, e, kty } = createPublicKey(key).export({ format: 'jwk' })
const kid = createHash('sha256').update(JSON.stringify({ e, kty, n })).digest('base64url')
const b64 = v => Buffer.from(JSON.stringify(v)).toString('base64url')

function token(aud) {
  const now = Math.floor(Date.now() / 1000)
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid })}.${b64({ iss: ISSUER, sub: SUBJECT, aud, iat: now, nbf: now - 30, exp: now + TTL })}`
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`
}

function mint() {
  for (const [name, aud] of Object.entries(AUDIENCES)) {
    const file = join(TOKEN_DIR, name)
    writeFileSync(`${file}.new`, token(aud), { mode: 0o644 })
    renameSync(`${file}.new`, file)
  }
}

const [cmd, dir] = process.argv.slice(2)
if (cmd === 'documents' && dir) {
  const doc = {
    issuer: ISSUER,
    jwks_uri: `${ISSUER}/openid/v1/jwks`,
    response_types_supported: ['id_token'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
  }
  writeFileSync(join(dir, 'openid-configuration'), JSON.stringify(doc))
  writeFileSync(join(dir, 'jwks'), JSON.stringify({ keys: [{ kty, n, e, kid, alg: 'RS256', use: 'sig' }] }))
} else if (cmd === 'serve') {
  mint()
  console.log(`tokens for ${SUBJECT} from ${ISSUER}, key ${kid}`)
  setInterval(mint, (TTL / 3) * 1000)
} else {
  console.error('usage: identity.mjs documents <dir> | serve')
  process.exit(2)
}

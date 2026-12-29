#!/usr/bin/env node
/**
 * Bootstrap secrets loader, for production.
 *
 * PROD (container, NODE_ENV=production or SM_ENV=production): fetches the secret and writes its values into
 * process.env, then (SPAWN_APP=1) starts the app in that environment.
 *
 * DEV: nothing is fetched or written. infra/scripts/team-env.mjs puts the development credentials into the command's
 * environment (infra/docs/TEAM_DEV_CREDENTIALS.md); no .env file is made.
 *
 * SM_SECRET_ID names the secret (default jeffi/production). Values already in process.env are never overwritten.
 *
 * Reads through the one secrets library (infra/shared/store-core/src/lib/secrets/index.mjs, which both
 * Dockerfiles copy to the same path): SECRETS_BACKEND=keyvault reads the same secret from Azure Key Vault
 * under its dash name (jeffi/production -> jeffi-production). SECRETS_BACKEND=env fetches nothing: the
 * pod's environment already holds the secret (a store pod's Kubernetes Secret, copied by the controller).
 */

import { loadSecretEnv, secretsBackend, keyVaultName, isSecretError } from '../shared/store-core/src/lib/secrets/index.mjs'
import { existsSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(__dirname, '../..')

const isProduction = process.env.NODE_ENV === 'production' || process.env.SM_ENV === 'production'
let SECRET_ID = process.env.SM_SECRET_ID || 'jeffi/production'
// Read when SM_SECRET_ID doesn't exist or can't be read yet (a new secret rolled out before it was made).
const SECRET_FALLBACK_ID = process.env.SM_SECRET_FALLBACK_ID
const REGION = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'
const FALLBACK = process.env.ALLOW_ENV_FALLBACK === 'true'
const FROM_ENV = process.env.SECRETS_BACKEND === 'env'
const BACKEND = FROM_ENV ? 'env' : secretsBackend()
const STORE = BACKEND === 'keyvault' ? 'Key Vault' : 'Secrets Manager'
const shown = id => (BACKEND === 'keyvault' ? `"${id}" (Key Vault "${keyVaultName(id)}")` : `"${id}"`)
// Secrets Manager's own error under the library's SecretError: its name and message, as this loader always printed.
const why = err => err?.cause ?? err

async function loadSecrets() {
  let blob
  try {
    blob = await loadSecretEnv(SECRET_ID, {
      region: REGION,
      fallbackId: SECRET_FALLBACK_ID,
      onFallback: err => {
        process.stderr.write(`[load-secrets] ${shown(SECRET_ID)} unavailable (${err?.cause?.name ?? err?.code ?? err?.name}); using ${shown(SECRET_FALLBACK_ID)}\n`)
        SECRET_ID = SECRET_FALLBACK_ID
      },
    })
  } catch (err) {
    if (isSecretError(err, 'Empty')) {
      const msg = `[load-secrets] Secret "${SECRET_ID}" exists but SecretString is empty`
      if (FALLBACK) {
        process.stderr.write(`${msg} — continuing\n`)
        return
      }
      process.stderr.write(`${msg}\n`)
      process.exit(1)
    }
    if (isSecretError(err, 'Invalid')) {
      process.stderr.write(`[load-secrets] SecretString for "${SECRET_ID}" is not valid JSON\n`)
      process.exit(1)
    }
    const msg = `[load-secrets] Failed to fetch ${shown(SECRET_ID)} from ${STORE}: ${why(err)?.message}`
    if (FALLBACK) {
      process.stderr.write(`${msg} — continuing (ALLOW_ENV_FALLBACK=true)\n`)
      return
    }
    process.stderr.write(`${msg}\nSet ALLOW_ENV_FALLBACK=true to skip SM.\n`)
    process.exit(1)
  }
  const secrets = blob.values

  // PROD: inject into process.env (same process as the app).
  let loaded = 0,
    skipped = 0
  for (const [key, value] of Object.entries(secrets)) {
    if (process.env[key] !== undefined) {
      skipped++
      continue
    }
    process.env[key] = value
    loaded++
  }
  process.stdout.write(
    `[load-secrets] Loaded ${loaded} secrets from "${SECRET_ID}" (${skipped} skipped — already set)\n`
  )
}

function devMode() {
  if (process.env.JEFFI_TEAM_ENV) return process.stdout.write('[load-secrets] Development credentials come from team-env\n')
  if (FALLBACK) return process.stderr.write('[load-secrets] No development credentials — continuing (ALLOW_ENV_FALLBACK=true)\n')
  // A file the old loader wrote still works until its owner moves to team-env; it is never refreshed.
  if (existsSync(resolve(process.env.ENV_OUT_DIR ? resolve(process.env.ENV_OUT_DIR) : REPO_ROOT, '.env.local'))) {
    return process.stderr.write('[load-secrets] Using the existing .env.local, which is no longer refreshed. To move to team credentials: node infra/scripts/team-env.mjs run -- <command>\n')
  }
  process.stderr.write(
    '[load-secrets] Development credentials are no longer written to .env.local. Start with:\n' +
      '  node infra/scripts/team-env.mjs run -- <command>\n'
  )
  process.exit(1)
}

if (FROM_ENV) process.stdout.write(`[load-secrets] "${SECRET_ID}" is in the environment already (SECRETS_BACKEND=env)\n`)
else if (isProduction) await loadSecrets()
else devMode()

// In prod, chain into the app WITHIN the same environment. The old Docker CMD
// (`node load-secrets.mjs && node cluster-server.js`) ran the server as a SEPARATE
// process, so the secrets injected into THIS process's env never reached it —
// the app booted with no JWT_SECRET/RDS_HOST/etc and failed its health check.
// Spawning the server as a child here means it inherits the now-populated env
// (and passes it to its forked workers). Only runs when told to via SPAWN_APP=1.
if (process.env.SPAWN_APP === '1') {
  const { spawn } = await import('child_process')
  // APP_ENTRY picks the process (a Next app's <app>/cluster-server.js, or a service's src/server.ts with
  // APP_NODE_ARGS='--import tsx'); paths are relative to the repo/image root. APP_ARGS go to the script.
  const entry = resolve(REPO_ROOT, process.env.APP_ENTRY || 'controller-service/cluster-server.js')
  const nodeArgs = (process.env.APP_NODE_ARGS || '').split(' ').filter(Boolean)
  const appArgs = (process.env.APP_ARGS || '').split(' ').filter(Boolean)
  const child = spawn(process.execPath, [...nodeArgs, entry, ...appArgs], { stdio: 'inherit', env: process.env, cwd: process.env.APP_CWD ? resolve(REPO_ROOT, process.env.APP_CWD) : dirname(entry) })
  child.on('exit', (code, signal) => {
    process.exit(signal ? 1 : (code ?? 0))
  })
  // Forward termination signals so container stop/restart is graceful.
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => child.kill(sig))
  }
}

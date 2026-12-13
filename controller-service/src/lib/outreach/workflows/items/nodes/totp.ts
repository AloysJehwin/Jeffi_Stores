// n8n's TOTP node (core.totp): the RFC 6238 code for this moment from a base32 secret kept in the platform secrets.

import { createHmac } from 'node:crypto'
import { NodeError } from '../errors'
import type { ItemsNodeExecutor } from '../types'
import { derive } from '../util'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '')
  if (!clean || [...clean].some(c => !B32.includes(c))) throw new Error('not base32')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

const HMAC: Record<string, string> = { SHA1: 'sha1', SHA224: 'sha224', SHA256: 'sha256', SHA384: 'sha384', SHA512: 'sha512', 'SHA3-224': 'sha3-224', 'SHA3-256': 'sha3-256', 'SHA3-384': 'sha3-384', 'SHA3-512': 'sha3-512' }

/** The code at `now` and the seconds it has left. */
export function totp(key: Buffer, now: Date, o: { algorithm?: string; digits?: number; period?: number } = {}): { token: string; secondsRemaining: number } {
  const period = Math.max(1, Math.floor(o.period ?? 30))
  const digits = Math.min(10, Math.max(6, Math.floor(o.digits ?? 6)))
  const seconds = Math.floor(now.getTime() / 1000)
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(seconds / period)))
  const mac = createHmac(HMAC[o.algorithm ?? 'SHA1'] ?? 'sha1', key).update(counter).digest()
  const at = mac[mac.length - 1] & 15
  const code = ((mac[at] & 127) * 2 ** 24 + mac[at + 1] * 2 ** 16 + mac[at + 2] * 2 ** 8 + mac[at + 3]) % 10 ** digits
  return { token: String(code).padStart(digits, '0'), secondsRemaining: period - (seconds % period) }
}

const totpNode: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]?.length ? ctx.inputs[0] : [{ json: {} }]
    const out = input.map((item, i) => {
      const name = String(ctx.param('secret', i, '') ?? '').trim()
      if (!name) throw new NodeError('Secret is not set', { itemIndex: i, description: 'Pick the name of a platform secret. Never type the key itself.' })
      const raw = ctx.helpers.secret(name)
      if (!raw) throw new NodeError(`The secret "${name}" has no value`, { itemIndex: i, description: 'Ask an admin to add it to the platform secrets.' })
      let key: Buffer
      try {
        key = base32Decode(raw)
      } catch {
        throw new NodeError('The secret is not a base32 key', { itemIndex: i, description: 'Use the key an authenticator app would scan (letters A-Z and digits 2-7).' })
      }
      const o = (ctx.param('options', i, {}) ?? {}) as { algorithm?: string; digits?: number; period?: number }
      return derive(item, i, totp(key, ctx.now, { algorithm: o.algorithm, digits: Number(o.digits) || 6, period: Number(o.period) || 30 }))
    })
    return { kind: 'output', outputs: [out] }
  },
}

export const TOTP_EXECUTORS: Record<string, ItemsNodeExecutor> = { 'core.totp': totpNode }

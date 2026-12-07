import 'server-only'
import sharp from 'sharp'
import { aiOcr } from '@/lib/shared/ai-client'
import { compareReceipt, typedChecks, type Expected } from './match'
import { saveReading } from './proofs'

export const PROOF_OCR_FEATURE = 'bank_transfer_proof'

async function textOf(f: { bytes: Buffer; mime: string }): Promise<string> {
  let { bytes, mime } = f
  if (mime.startsWith('image/')) {
    bytes = await sharp(bytes).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer()
    mime = 'image/jpeg'
  }
  const r = await aiOcr(bytes.toString('base64'), mime, { feature: PROOF_OCR_FEATURE })
  return r.ok ? r.text : ''
}

/** Reads the files and stores the per-field comparison. Never throws: a proof stands without it. */
export async function readProof(proofId: string, files: { bytes: Buffer; mime: string }[], expected: Expected): Promise<void> {
  const unread = { status: 'failed' as const, fields: null, checks: typedChecks(expected) }
  try {
    const texts: string[] = []
    for (const f of files) texts.push(await textOf(f).catch(() => ''))
    const text = texts.filter(Boolean).join('\n')
    await saveReading(proofId, text.trim() ? { status: 'done', ...compareReceipt(text, expected) } : unread)
  } catch (err) {
    console.warn('[bank-transfer] proof reading failed', proofId, (err as Error)?.message)
    await saveReading(proofId, unread).catch(() => {})
  }
}

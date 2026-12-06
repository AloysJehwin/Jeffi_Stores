import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { execute } from '@jeffi/resilience'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'

// S3 in prod; a local directory when DOCUMENTS_BUCKET is unset (dev). Keys are tenant-scoped.
const BUCKET = process.env.DOCUMENTS_BUCKET
const LOCAL_DIR = process.env.DOCUMENTS_LOCAL_DIR || path.join(process.cwd(), '.documents')
const s3 = BUCKET ? new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' }) : null

function localPath(key: string): string {
  const root = path.resolve(LOCAL_DIR)
  const file = path.resolve(root, key)
  if (!file.startsWith(root + path.sep)) throw new Error('Invalid storage key')
  return file
}

export const putPdf = (key: string, body: Buffer) => putObject(key, body, 'application/pdf')

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  if (s3) {
    const command = new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType })
    // The SDK retries; this adds the time limit and the breaker.
    await execute('s3', abortSignal => s3.send(command, { abortSignal }))
    return
  }
  const file = localPath(key)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, body)
}

export async function getPdf(key: string): Promise<Buffer> {
  if (s3) {
    const command = new GetObjectCommand({ Bucket: BUCKET, Key: key })
    const r = await execute('s3', abortSignal => s3.send(command, { abortSignal }))
    return Buffer.from(await r.Body!.transformToByteArray())
  }
  return readFile(localPath(key))
}

/** 1-hour signed URL on S3; the service's own /documents/:id/pdf route in dev. */
export async function pdfUrl(key: string, fallback: string): Promise<string> {
  if (s3) return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 })
  return fallback
}

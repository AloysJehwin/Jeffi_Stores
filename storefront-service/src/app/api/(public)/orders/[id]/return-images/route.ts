import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { fromPortal } from '@/lib/orders/order-owner'
import { queryOne } from '@/lib/shared/db'
import { staticAwsCredentials } from '@/lib/shared/aws-credentials'
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { getTranslations } from 'next-intl/server'

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: staticAwsCredentials(),
})

const BUCKET_NAME = process.env.S3_BUCKET_NAME || 'jeffi-stores-bucket'
const KEY_PREFIX = process.env.S3_KEY_PREFIX ? `${process.env.S3_KEY_PREFIX}/` : ''
const CLOUDFRONT_URL = process.env.CLOUDFRONT_URL?.replace(/\/$/, '') ?? ''
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_SIZE = 5 * 1024 * 1024

function getS3Url(key: string) {
  const fullKey = KEY_PREFIX ? `${KEY_PREFIX}${key}` : key
  if (CLOUDFRONT_URL) return `${CLOUDFRONT_URL}/${fullKey}`
  return `https://${BUCKET_NAME}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${fullKey}`
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  try {
    const { id } = await params
    const authUser = await authenticateUser(request)
    if (!authUser) return NextResponse.json({ error: t('errors.orders.unauthorized') }, { status: 401 })

    const mine = ownOrderSql('orders', '$2', fromPortal(authUser, request))
    const order = await queryOne(`SELECT id FROM orders WHERE id = $1 AND ${mine} AND status = 'delivered'`, [id, authUser.userId])
    if (!order) return NextResponse.json({ error: t('errors.orders.notEligible') }, { status: 404 })

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: t('errors.orders.noFile') }, { status: 400 })
    if (!ALLOWED_TYPES.includes(file.type))
      return NextResponse.json({ error: t('errors.orders.invalidFileType') }, { status: 400 })
    if (file.size > MAX_SIZE) return NextResponse.json({ error: t('errors.orders.fileTooLarge') }, { status: 400 })

    const buffer = Buffer.from(await file.arrayBuffer())
    const timestamp = Date.now()
    const sanitizedName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const s3Key = `returns/${id}/${timestamp}-${sanitizedName}`

    const resized = await sharp(buffer)
      .rotate()
      .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()

    await s3Client.send(
      new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: `${KEY_PREFIX}${s3Key}`,
        Body: resized,
        ContentType: 'image/jpeg',
      })
    )

    return NextResponse.json({ url: getS3Url(s3Key) })
  } catch {
    return NextResponse.json({ error: t('errors.orders.uploadFailed') }, { status: 500 })
  }
}

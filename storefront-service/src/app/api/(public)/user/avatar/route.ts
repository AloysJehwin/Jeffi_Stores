import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { uploadAvatarImage } from '@/lib/shared/s3'
import { query } from '@/lib/shared/db'

const MAX_SIZE = 2 * 1024 * 1024
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp']

export async function POST(request: NextRequest) {
  const t = await getTranslations('account')
  const authUser = await authenticateUser(request)
  if (!authUser) return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })

  try {
    const formData = await request.formData()
    const file = formData.get('file') as File | null
    if (!file) return NextResponse.json({ error: t('errors.user.noFile') }, { status: 400 })
    if (!ALLOWED.includes(file.type))
      return NextResponse.json({ error: t('errors.user.fileType') }, { status: 400 })
    if (file.size > MAX_SIZE) return NextResponse.json({ error: t('errors.user.fileSize') }, { status: 400 })

    const buffer = Buffer.from(await file.arrayBuffer())
    const { url, s3Key } = await uploadAvatarImage(buffer, authUser.userId)

    await query(
      'UPDATE users SET avatar_url = $1, avatar_s3_key = $2, avatar_is_custom = true, updated_at = NOW() WHERE id = $3',
      [url, s3Key, authUser.userId]
    )

    return NextResponse.json({ avatarUrl: url })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || t('errors.user.uploadFailed') }, { status: 500 })
  }
}

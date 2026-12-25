import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { queryOne } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { logActivity } from '@/lib/shared/activity'
import { parseBody, zNonEmpty, zPhone, zPhoneFor, zDob } from '@/lib/shared/validate'
import { formatDob } from '@/lib/shared/format'
import { withApiErrors } from '@storefront/lib/api-messages'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { orderUpdates } from '@/lib/messaging/abroad'
import { CHANNEL_LABEL } from '@/lib/messaging/audiences'

const UserFields = z.object({
  firstName: zNonEmpty.optional(),
  lastName: zNonEmpty.optional(),
  phone: zPhone.optional(),
  notificationChannel: z.enum(['email', 'sms', 'whatsapp']).optional(),
  dateOfBirth: zDob.optional(),
})
const anyField = (d: z.infer<typeof UserFields>) =>
  d.firstName !== undefined ||
  d.lastName !== undefined ||
  d.phone !== undefined ||
  d.notificationChannel !== undefined ||
  d.dateOfBirth !== undefined
const AT_LEAST_ONE = { message: 'At least one field must be provided' }

async function patch(request: NextRequest) {
  const t = await getTranslations('account')
  try {
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    }

    const userId = authUser.userId
    const body = await request.json()
    // The store's country sets the phone rule: 10 digits in India, any number abroad, saved E.164.
    const region = await getStoreRegion()
    const schema = UserFields.extend({ phone: zPhoneFor(region.country).optional() }).refine(anyField, AT_LEAST_ONE)
    const parsed = parseBody(schema, body)
    if (!parsed.ok) return parsed.response
    const { firstName, lastName, phone, notificationChannel, dateOfBirth } = parsed.data

    const existing = await queryOne(
      'SELECT first_name, last_name, phone, phone_verified, notification_channel, date_of_birth FROM users WHERE id = $1',
      [userId]
    )
    if (!existing) {
      return NextResponse.json({ error: t('errors.user.userNotFound') }, { status: 404 })
    }

    const resolvedFirstName = firstName !== undefined ? firstName : existing.first_name
    const resolvedLastName = lastName !== undefined ? lastName : existing.last_name

    if (!resolvedFirstName) {
      return NextResponse.json({ error: t('errors.user.firstNameRequired') }, { status: 400 })
    }

    let normalizedPhone = phone === undefined ? existing.phone : null
    if (phone) {
      normalizedPhone = storedPhone(phone, region.country)
      if (!normalizedPhone) {
        return NextResponse.json({ error: t(region.isIndia ? 'errors.user.invalidMobile' : 'home.errors.phoneIntl') }, { status: 400 })
      }
    }

    // Outside India messages go only to a verified phone the store's own number reaches.
    if (!region.isIndia && notificationChannel && notificationChannel !== 'email') {
      const updates = await orderUpdates({ phone: normalizedPhone, phone_verified: existing.phone_verified && normalizedPhone === existing.phone })
      if (!updates?.reachable.includes(notificationChannel)) {
        return NextResponse.json({ error: t('home.updates.unreachable', { channels: CHANNEL_LABEL[notificationChannel] }) }, { status: 400 })
      }
    }

    const resolvedChannel = notificationChannel !== undefined ? notificationChannel : existing.notification_channel
    const resolvedDob = dateOfBirth !== undefined ? dateOfBirth : formatDob(existing.date_of_birth)

    // Sign-in codes go to a verified number, so a changed one starts unverified.
    const updatedUser = await queryOne(
      `UPDATE users SET first_name = $1, last_name = $2, phone = $3::text, notification_channel = $4,
                        phone_verified = phone_verified AND phone IS NOT DISTINCT FROM $3::text,
                        phone_verified_at = CASE WHEN phone IS NOT DISTINCT FROM $3::text THEN phone_verified_at END,
                        date_of_birth = $5, updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [resolvedFirstName, resolvedLastName || null, normalizedPhone, resolvedChannel, resolvedDob, userId]
    )

    if (!updatedUser) {
      return NextResponse.json({ error: t('errors.user.profileUpdateFailed') }, { status: 500 })
    }

    logActivity({
      userId,
      kind: 'profile_updated',
      summary: 'Updated profile',
      metadata: {
        fields: ['firstName', 'lastName', 'phone', 'notificationChannel', 'dateOfBirth'].filter(
          f => body[f] !== undefined
        ),
      },
    }).catch(() => {})

    const user = {
      id: updatedUser.id,
      email: updatedUser.email,
      firstName: updatedUser.first_name,
      lastName: updatedUser.last_name,
      phone: updatedUser.phone,
      notificationChannel: updatedUser.notification_channel,
      dateOfBirth: formatDob(updatedUser.date_of_birth),
      createdAt: updatedUser.created_at,
    }

    return NextResponse.json({ user })
  } catch {
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

export const PATCH = withApiErrors(patch)

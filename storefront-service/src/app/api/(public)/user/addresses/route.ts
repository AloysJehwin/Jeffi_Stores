import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { logActivity } from '@/lib/shared/activity'
import { parseBody, zNonEmpty, zPhone, zPhoneFor, zIndianPin, zAddress } from '@/lib/shared/validate'
import { addressCountryCode, countryNameFor, isCountryCode } from '@/lib/shared/address-formats'
import { withApiErrors } from '@storefront/lib/api-messages'
import { toE164 } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'

const CreateAddressSchema = z.object({
  address_type: z.string().optional().default('shipping'),
  full_name: zNonEmpty,
  phone: zPhone,
  address_line1: zNonEmpty,
  address_line2: z.string().nullish(),
  landmark: z.string().nullish(),
  city: zNonEmpty,
  state: zNonEmpty,
  postal_code: zIndianPin,
  country: z.string().optional().default('India'),
  country_code: z.string().refine(isCountryCode, 'invalidOption').nullish(),
  is_default: z.boolean().optional().default(false),
})

async function get(request: NextRequest) {
  const t = await getTranslations('account')
  try {
    const user = await authenticateUser(request)
    if (!user) {
      return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    }

    const userId = user.userId

    const addresses = await queryMany(
      'SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC',
      [userId]
    )

    return NextResponse.json({ addresses: addresses || [] })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

async function post(request: NextRequest) {
  const t = await getTranslations('account')
  try {
    const user = await authenticateUser(request)
    if (!user) {
      return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    }

    const userId = user.userId

    const body = await request.json()
    // The country picks the address rules; India keeps the schema above.
    const countryCode = addressCountryCode(body)
    // The store's country sets the phone rule: 10 digits in India, any number abroad, saved E.164.
    const region = await getStoreRegion()
    const base = CreateAddressSchema.extend({ phone: zPhoneFor(region.country) })
    const parsed = countryCode === 'IN' ? parseBody(base, body) : parseBody(base.extend(zAddress(countryCode).shape), body)
    if (!parsed.ok) return parsed.response
    const {
      address_type,
      full_name,
      address_line1,
      address_line2,
      landmark,
      city,
      state,
      postal_code,
      country,
      phone,
      is_default,
    } = parsed.data

    if (!phone) {
      return NextResponse.json({ error: t('errors.user.phoneRequired') }, { status: 400 })
    }
    const normalizedPhone = toE164(phone, region.country)
    if (!normalizedPhone) {
      return NextResponse.json({ error: t(region.isIndia ? 'errors.user.invalidMobile' : 'addressFormat.phoneInvalid') }, { status: 400 })
    }

    if (is_default) {
      await query('UPDATE addresses SET is_default = false WHERE user_id = $1 AND address_type = $2', [
        userId,
        address_type,
      ])
    }

    const address = await queryOne(
      `INSERT INTO addresses (user_id, address_type, full_name, address_line1, address_line2, landmark, city, state, postal_code, country, phone, is_default, country_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        userId,
        address_type,
        full_name,
        address_line1,
        address_line2 || null,
        landmark || null,
        city,
        state,
        postal_code,
        countryCode === 'IN' ? country || 'India' : countryNameFor(countryCode, country),
        normalizedPhone,
        is_default || false,
        countryCode,
      ]
    )

    if (!address) {
      return NextResponse.json({ error: t('errors.user.addressCreateFailed') }, { status: 500 })
    }

    logActivity({
      userId,
      kind: 'address_added',
      referenceId: address.id,
      referenceType: 'addresses',
      summary: `Added ${address_type || 'a'} address: ${city}, ${state}`,
      metadata: { address_type, city, state, postal_code },
    }).catch(() => {})

    return NextResponse.json({ address })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

export const GET = withApiErrors(get)
export const POST = withApiErrors(post)

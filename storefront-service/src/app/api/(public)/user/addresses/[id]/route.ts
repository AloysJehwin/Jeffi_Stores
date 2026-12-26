import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { orderAddressSql } from '@jeffi/gst'
import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { logActivity } from '@/lib/shared/activity'
import { parseBody, zNonEmpty, zPhone, zPhoneFor, zIndianPin, zAddress } from '@/lib/shared/validate'
import { addressCountryCode, countryNameFor, isCountryCode } from '@/lib/shared/address-formats'
import { withApiErrors } from '@storefront/lib/api-messages'
import { toE164 } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'

const UpdateAddressSchema = z.object({
  full_name: zNonEmpty.optional(),
  phone: zPhone.optional(),
  address_line1: zNonEmpty.optional(),
  address_line2: z.string().nullish(),
  landmark: z.string().nullish(),
  city: zNonEmpty.optional(),
  state: zNonEmpty.optional(),
  postal_code: zIndianPin.optional(),
  country_code: z.string().refine(isCountryCode, 'invalidOption').nullish(),
})

// Orders from before checkout kept a copy have only this row: they take their copy before it changes or goes.
const keepOnOrders = (addressId: string, userId: string) =>
  withTransaction(async client => {
    // The order's address stays as it was, so its change log says nothing.
    await client.query(`SELECT set_config('audit.skip', 'true', true)`)
    await client.query(
      `UPDATE orders o
          SET shipping_address_snapshot = ${orderAddressSql('o')}, billing_address_snapshot = ${orderAddressSql('o', 'billing')}
        WHERE o.user_id = $2
          AND ((o.shipping_address_id = $1::uuid AND COALESCE(o.shipping_address_snapshot, '{}') = '{}')
            OR (o.billing_address_id = $1::uuid AND COALESCE(o.billing_address_snapshot, '{}') = '{}'))`,
      [addressId, userId]
    )
  })

async function patch(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  const { id } = await params
  try {
    const user = await authenticateUser(request)
    if (!user) {
      return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    }

    const userId = user.userId
    const addressId = id
    const body = await request.json()
    // The country picks the address rules; India keeps the schema above. Elsewhere the whole address is required,
    // since every column is written.
    const countryCode = addressCountryCode(body)
    // The store's country sets the phone rule: 10 digits in India, any number abroad, saved E.164.
    const region = await getStoreRegion()
    const base = UpdateAddressSchema.extend({ phone: zPhoneFor(region.country).optional() })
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
    } = { ...body, ...parsed.data }

    if (!phone) {
      return NextResponse.json({ error: t('errors.user.phoneRequired') }, { status: 400 })
    }
    const normalizedPhone = toE164(phone, region.country)
    if (!normalizedPhone) {
      return NextResponse.json({ error: t(region.isIndia ? 'errors.user.invalidMobile' : 'addressFormat.phoneInvalid') }, { status: 400 })
    }

    if (is_default) {
      await query('UPDATE addresses SET is_default = false WHERE user_id = $1 AND address_type = $2 AND id != $3', [
        userId,
        address_type,
        addressId,
      ])
    }

    await keepOnOrders(addressId, userId)
    const address = await queryOne(
      `UPDATE addresses SET
        address_type = $1, full_name = $2, address_line1 = $3, address_line2 = $4,
        landmark = $5, city = $6, state = $7, postal_code = $8, country = $9,
        phone = $10, is_default = $11, country_code = $14, updated_at = NOW()
       WHERE id = $12 AND user_id = $13
       RETURNING *`,
      [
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
        addressId,
        userId,
        countryCode,
      ]
    )

    if (!address) {
      return NextResponse.json({ error: t('errors.user.addressNotFound') }, { status: 404 })
    }

    logActivity({
      userId,
      kind: 'address_updated',
      referenceId: addressId,
      referenceType: 'addresses',
      summary: `Updated ${address_type || 'an'} address: ${city}, ${state}`,
      metadata: { address_type, city, state, postal_code },
    }).catch(() => {})

    return NextResponse.json({ address })
  } catch (err) {
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

async function handleDelete(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations('account')
  const { id } = await params
  try {
    const user = await authenticateUser(request)
    if (!user) {
      return NextResponse.json({ error: t('errors.account.unauthorized') }, { status: 401 })
    }

    const userId = user.userId
    const addressId = id

    const address = await queryOne('SELECT is_default FROM addresses WHERE id = $1 AND user_id = $2', [
      addressId,
      userId,
    ])

    if (!address) {
      return NextResponse.json({ error: t('errors.user.addressNotFound') }, { status: 404 })
    }

    if (address.is_default) {
      return NextResponse.json(
        { error: t('errors.user.defaultAddress') },
        { status: 400 }
      )
    }

    // Null out FK references in orders — snapshot columns preserve the actual address data
    await keepOnOrders(addressId, userId)
    await query('UPDATE orders SET shipping_address_id = NULL WHERE shipping_address_id = $1', [addressId])
    await query('UPDATE orders SET billing_address_id = NULL WHERE billing_address_id = $1', [addressId])

    await query('DELETE FROM addresses WHERE id = $1 AND user_id = $2', [addressId, userId])

    logActivity({
      userId,
      kind: 'address_removed',
      referenceId: addressId,
      referenceType: 'addresses',
      summary: 'Removed an address',
    }).catch(() => {})

    return NextResponse.json({ message: t('errors.user.addressDeleted') })
  } catch (err) {
    return NextResponse.json({ error: t('errors.account.server') }, { status: 500 })
  }
}

export const PATCH = withApiErrors(patch)
export const DELETE = withApiErrors(handleDelete)

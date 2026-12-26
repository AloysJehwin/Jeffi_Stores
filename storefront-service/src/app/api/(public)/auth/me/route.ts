import { NextRequest, NextResponse } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { POLICY_VERSION } from '@/lib/legals/policies'
import { formatDob } from '@/lib/shared/format'
import { birthDateOptional } from '@/lib/auth/signup-dob'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { orderUpdates } from '@/lib/messaging/abroad'

export async function GET(request: NextRequest) {
  try {
    // Business users browse the storefront on their business_sid; every other storefront endpoint
    // (cart, addresses) accepts them via authenticateAnyUser, so /me must too or /account bounces a
    // logged-in business user to /login on reload. The row filter below no longer excludes them.
    const userPayload = await authenticateAnyUser(request)
    if (!userPayload) return NextResponse.json({ user: null })

    const user = await queryOne<any>(
      `SELECT id, email, first_name, last_name, phone, phone_verified, date_of_birth, created_at, avatar_url, user_type, policies_accepted_version, notification_channel
       FROM users WHERE id = $1`,
      [userPayload.userId]
    )
    if (!user) return NextResponse.json({ user: null })

    const dateOfBirth = formatDob(user.date_of_birth)
    const { country, isIndia } = await getStoreRegion()

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        phone: user.phone,
        phoneVerified: user.phone_verified,
        dateOfBirth,
        requiresDob: dateOfBirth === null && !birthDateOptional(country),
        createdAt: user.created_at,
        avatarUrl: user.avatar_url || null,
        isBusiness: user.user_type === 'business',
        policiesAcceptedVersion: user.policies_accepted_version,
        requiresPolicyAcceptance: user.policies_accepted_version !== POLICY_VERSION,
        policyVersion: POLICY_VERSION,
        ...(isIndia ? {} : { orderUpdates: await orderUpdates(user) }),
      },
    })
  } catch (err) {
    console.error('[route]', err)
    // Our fault, not a sign-out: the page keeps the user it knows and asks again.
    return NextResponse.json({ user: null }, { status: 500 })
  }
}

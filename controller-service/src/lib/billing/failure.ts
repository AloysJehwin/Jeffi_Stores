import 'server-only'
import { NextResponse } from 'next/server'
import { controllerApi } from '@/lib/i18n/api-text'
import { PaymentAbroadOff } from '@controller/lib/region/intl-billing'

/** What an owner's billing route answers when a change failed: why a store abroad can't pay online yet, else "try again". */
export async function billingFailure(e: unknown, tag: string): Promise<NextResponse> {
  if (e instanceof PaymentAbroadOff) return NextResponse.json({ error: await controllerApi('payAbroad') }, { status: 409 })
  console.error(tag, (e as Error)?.message || e)
  return NextResponse.json({ error: await controllerApi('couldNotUpdateYourSubscriptionPleaseTry') }, { status: 502 })
}

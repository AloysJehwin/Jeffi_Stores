import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { channelAdmin, withPlan } from '@/lib/channels/route'
import { sourceStatuses } from '@/lib/enquiries/connection'
import { ENQUIRY_SETTING, enquirySwitches } from '@/lib/enquiries/notify'
import { writeSettings } from '@/lib/google-ads/notify'
import { adminApi } from '@/lib/i18n/api-text'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

/** The sources with how they are doing, and who hears of a new enquiry. */
export async function GET(request: NextRequest) {
  const admin = await channelAdmin(request, 'enquiries:read', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const [sources, notify] = await Promise.all([sourceStatuses(hasScope(admin.role, admin.scopes, 'enquiries:write')), enquirySwitches()])
  return NextResponse.json({ sources, notify })
}

const Switches = z.object({ bell: z.boolean().optional(), mail: z.boolean().optional() })

/** The switches of the bell and the mail. */
export async function PATCH(request: NextRequest) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const parsed = parseBody(Switches, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const values = Object.fromEntries((['bell', 'mail'] as const).filter(k => parsed.data[k] !== undefined).map(k => [ENQUIRY_SETTING[k], String(parsed.data[k])]))
  if (!Object.keys(values).length) return NextResponse.json({ error: await adminApi('noFieldsToUpdate') }, { status: 400 })
  await writeSettings(values)
  return NextResponse.json({ notify: await enquirySwitches() })
}

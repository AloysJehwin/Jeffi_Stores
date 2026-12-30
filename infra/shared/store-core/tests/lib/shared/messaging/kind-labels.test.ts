import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { getTranslations } from 'next-intl/server'
import { messageKindLabel, messageKindText } from '@/lib/shared/messaging/kind-labels'

const core = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../i18n/messages/en/admin.core.json'), 'utf8'))
const t = (await getTranslations('admin.core')) as any

describe('the names of logged mails and messages', () => {
  it('are the same in an export as on the page', () => {
    for (const [code, name] of Object.entries(core.audit.logKind)) expect([code, messageKindLabel(code)]).toEqual([code, name])
    for (const code of ['admin_otp', 'return_status', 'payment_dispute_admin', 'brand_new_kind', '']) expect(messageKindText(t, code)).toBe(messageKindLabel(code))
  })

  it('say what an abbreviation stands for, and spell out a code nobody named', () => {
    expect(['otp', 'owner_otp', 'admin_cert_invite', 'po_receive', 'payment_dispute_admin', 'brand_new_kind', '', null].map(messageKindLabel)).toEqual([
      'Sign-in code',
      'Owner sign-in code',
      'Admin certificate invite',
      'Purchase order receive',
      'Payment dispute (team)',
      'Brand new kind',
      'Other',
      'Other',
    ])
  })
})

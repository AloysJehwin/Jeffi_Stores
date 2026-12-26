import 'server-only'
import {
  sendAuditedMail,
  mailShell,
  customerMailFromAsync,
  adminMailFrom,
  currentBrandNameAsync,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
} from './shared'
import { getTranslator } from '@jeffi/i18n/load'
import { mailFor } from './recipient'

// Plain-text part: the code alone on its own line helps mail clients offer "Copy code".
const otpText = async (locale: string, otp: string, lead: string) =>
  `${lead}\n\n${otp}\n\n${(await getTranslator(locale, 'email.otpText'))('expiry')}`

export async function sendOTPEmail(email: string, otp: string, name?: string, page?: string | null) {
  const contactLine = await storeContactLine()
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email.otp', { kind: 'customer', email, page })
  const { t } = m
  const subject = t('subject', { otp, brand })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('title'),
    preheader: t('preheader', { otp, brand }),
    content: `
      <p>${name ? t('greeting', { name }) : t('greetingNoName')}</p>

      <div class="code-box">${otp}</div>

      <p>${t('enterCode')}</p>

      <div class="warning">
        <strong>${t('expires')}</strong>
        <br>
        <small>${t('doNotShare')}</small>
      </div>

      <p>${t('notYou')}</p>
    `,
    footerLines: [address, contactLine],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject,
      html,
      text: await otpText(m.locale, otp, t('textLead', { otp, brand })),
      locale: m.locale,
      kind: 'otp',
      templateName: 'otp',
      redactBody: true,
      entityType: null,
      entityId: null,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

/** A mobile-number verification code, by email: the fallback when WhatsApp and SMS can't send it. */
export async function sendPhoneOTPEmail(email: string, otp: string, phone: string, name?: string) {
  const contactLine = await storeContactLine()
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email.phoneOtp', { kind: 'customer', email })
  const { t } = m
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('title'),
    preheader: t('preheader', { otp, brand }),
    content: `
      <p>${name ? t('greeting', { name }) : t('greetingNoName')}</p>

      <div class="code-box">${otp}</div>

      <p>${t.markup('enterCode', { phone, strong: chunks => `<strong>${chunks}</strong>` })}</p>

      <div class="warning">
        <strong>${t('expires')}</strong>
        <br>
        <small>${t('doNotShare')}</small>
      </div>

      <p>${t('notYou')}</p>
    `,
    footerLines: [address, contactLine],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject: t('subject', { otp, brand }),
      html,
      text: await otpText(m.locale, otp, t('textLead', { otp, brand, phone })),
      locale: m.locale,
      kind: 'otp',
      templateName: 'otp',
      redactBody: true,
      entityType: null,
      entityId: null,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendAdminOTPEmail(email: string, otp: string, name?: string, opts?: { anyAccount?: boolean }) {
  const from = adminMailFrom()
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.adminOtp', { kind: opts?.anyAccount ? 'account' : 'staff', email })
  const { t } = m
  const subject = t('subject', { otp, brand })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('title'),
    preheader: t('preheader', { otp, brand }),
    content: `
      <p>${name ? t('greeting', { name }) : t('greetingNoName')}</p>

      <div class="code-box mono">${otp}</div>

      <p>${t('enterCode')}</p>

      <div class="danger">
        <strong>${t('expires')}</strong>
        <br>
        <small>${t('notYou')}</small>
      </div>
    `,
    footerLines: [t('footer', { brand }), t('automated')],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject,
      html,
      text: await otpText(m.locale, otp, t('textLead', { otp, brand })),
      locale: m.locale,
      kind: 'otp',
      templateName: 'admin_otp',
      redactBody: true,
      entityType: null,
      entityId: null,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendWelcomeEmail(email: string, name: string) {
  const baseUrl = await storeBaseUrlAsync()
  const contactLine = await storeContactLine()
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const m = await mailFor('email.welcome', { kind: 'customer', email })
  const { t } = m
  const subject = t('subject', { brand })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('subject', { brand }),
    preheader: t('preheader', { brand }),
    content: `
      <p>${t('greeting', { name })}</p>
      <p>${t('thanks')}</p>

      <p>${t('withAccount')}</p>
      <ul>
        <li>${t('browse')}</li>
        <li>${t('track')}</li>
        <li>${t('checkout')}</li>
        <li>${t('support')}</li>
      </ul>

      <div class="cta">
        <a href="${baseUrl}${m.href('/products')}" class="button" style="color:#ffffff;">
          ${t('cta')}
        </a>
      </div>

      <p>${t('questions')}</p>
    `,
    footerLines: [address, contactLine],
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject,
      html,
      kind: 'welcome',
      templateName: 'welcome',
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

import { CERT_PORTAL, type PortalSurfaceConfig } from '@/lib/tenancy/portal-config'

// CERT_PORTAL with its words in the viewer's language; paths and endpoints unchanged.
// i18n-keys: controller.console.certportal.portal.points.*
export function certPortal(t: (key: string) => string): PortalSurfaceConfig {
  return {
    ...CERT_PORTAL,
    navTitle: t('certportal.portal.navTitle'),
    signIn: {
      heading: t('certportal.portal.heading'),
      description: t('certportal.portal.description'),
      footnote: t('certportal.portal.footnote'),
      emailHint: t('certportal.portal.emailHint'),
    },
    brand: {
      badge: t('certportal.portal.navTitle'),
      heading: t('certportal.portal.brandHeading'),
      points: ['download', 'signIn', 'oneTime', 'help'].map(k => t(`certportal.portal.points.${k}`)),
      footnote: t('certportal.portal.brandFootnote'),
      mobileIntro: t('certportal.portal.mobileIntro'),
    },
  }
}

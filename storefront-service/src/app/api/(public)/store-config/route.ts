import { NextResponse } from 'next/server'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { contentLocaleForRequest } from '@/lib/i18n/content/overlay'
import { localizeStorefrontContent } from '@/lib/i18n/content/site-content'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'
import { resolveTenant } from '@/lib/tenancy/tenant-context'
import { publicManualMethod, shopperManualMethods } from '@/lib/payments/manual-methods/catalog'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { parseHours } from '@/lib/site/hours'
import { deliveryIsExtra } from '@/lib/shipping/zones-load'

export const dynamic = 'force-dynamic'

// Public, browser-safe store config. Bridges DB-backed settings to client
// components that previously read NEXT_PUBLIC_* env vars at build time.
// Contains NO secrets — only display identity, feature toggles, storefront limits.
export async function GET() {
  const [c, region] = await Promise.all([getSiteControls(), getStoreRegion()])
  const storefront = await localizeStorefrontContent(c.storefront, await contentLocaleForRequest())
  const aiStorefrontEnabled = await storefrontAiAllowed().catch(() => false)
  // Store slug so the client can namespace on-device AI artifacts (the LoRA adapter) per tenant
  // (#489). Non-secret; null on the platform/flagship host.
  const slug = (await resolveTenant().catch(() => null))?.slug ?? null
  return NextResponse.json(
    {
      slug,
      identity: {
        name: c.identity.name,
        email: c.identity.email,
        // Shoppers are never shown the store's phone number.
        phone: '',
        web: c.identity.web,
        logoUrl: c.identity.logoUrl,
        // The app's support page: the address and opening hours the web's shows.
        address: c.identity.address ?? '',
        hours: parseHours(storefront.businessHours ?? ''),
      },
      flags: {
        razorpayEnabled: c.flags.razorpayEnabled,
        upiEnabled: c.flags.upiEnabled,
        codEnabled: c.flags.codEnabled,
        bankTransferEnabled: c.flags.bankTransferEnabled,
        razorpayBankTransferEnabled: c.flags.razorpayBankTransferEnabled,
        manualPaymentsEnabled: !!c.flags.manualPaymentsEnabled,
        gstEnabled: c.flags.gstEnabled,
        ondeviceSummaryEnabled: c.flags.ondeviceSummaryEnabled,
        ondeviceFinetuneEnabled: c.flags.ondeviceFinetuneEnabled,
        ondeviceSummaryMobileEnabled: c.flags.ondeviceSummaryMobileEnabled,
        ondeviceSummaryDesktopEnabled: c.flags.ondeviceSummaryDesktopEnabled,
        ondeviceFinetuneMobileEnabled: c.flags.ondeviceFinetuneMobileEnabled,
        ondeviceFinetuneDesktopEnabled: c.flags.ondeviceFinetuneDesktopEnabled,
        aiStorefrontEnabled,
        digitalProductsEnabled: c.flags.digitalProductsEnabled,
        subscriptionsEnabled: c.flags.subscriptionsEnabled,
        vaultDownloadsEnabled: c.flags.vaultDownloadsEnabled,
      },
      orderAutoCancelMinutes: c.values.orderAutoCancelMinutes,
      storefront: {
        featuredLimit: c.storefront.featuredLimit,
        newArrivalsLimit: c.storefront.newArrivalsLimit,
        metaTagline: storefront.metaTagline,
      },
      // Payee details the owner chose to show shoppers (manual methods); empty when off.
      manualMethods: c.flags.manualPaymentsEnabled ? shopperManualMethods(c).map(publicManualMethod) : [],
      // Country, currency, time zone, tax regime and financial-year month, so the app formats money and dates like the store.
      region,
      deliveryExtra: await deliveryIsExtra(region),
    },
    // No browser/CDN caching: flag changes must reach clients within the
    // reader's own 30s server-side TTL, not compound with a browser cache
    // window. The payload is tiny and per-store, so this is cheap.
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}

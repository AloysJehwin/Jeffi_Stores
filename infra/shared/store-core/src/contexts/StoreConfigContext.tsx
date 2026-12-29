'use client'

import { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react'
import type { SiteChrome } from '@/lib/site/chrome-types'
import type { PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import type { ReturnsRegion } from '@/lib/export/region'

export interface StoreConfig {
  /** Tenant slug, or null on the platform/flagship host. Used to namespace on-device AI (#489). */
  slug: string | null
  identity: {
    name: string
    email: string
    phone: string
    web: string
    logoUrl: string
  }
  flags: {
    razorpayEnabled: boolean
    upiEnabled: boolean
    codEnabled: boolean
    bankTransferEnabled?: boolean
    razorpayBankTransferEnabled?: boolean
    manualPaymentsEnabled?: boolean
    gstEnabled: boolean
    ondeviceSummaryEnabled: boolean
    ondeviceFinetuneEnabled: boolean
    ondeviceSummaryMobileEnabled: boolean
    ondeviceSummaryDesktopEnabled: boolean
    ondeviceFinetuneMobileEnabled: boolean
    ondeviceFinetuneDesktopEnabled: boolean
    /** The store's plan includes storefront AI (ai:storefront). Hide AI features when false. */
    aiStorefrontEnabled: boolean
    /** Site Controls masters for the digital/vault/subscription storefront treatment. */
    digitalProductsEnabled: boolean
    subscriptionsEnabled: boolean
    vaultDownloadsEnabled: boolean
    /** Show the 'Made with Jeffi Commerce' footer link: the plan allows it and the store has not hidden it. */
    poweredBy: boolean
  }
  /** ecom origin for the footer link (a client component cannot read it). */
  ecomOrigin?: string
  /** The store's storefront, set on the business app only: its policy pages live there. */
  storefrontOrigin?: string
  orderAutoCancelMinutes: number
  storefront: {
    featuredLimit: number
    newArrivalsLimit: number
    /** The store's own trade line, shown under its name. Empty renders nothing. */
    metaTagline: string
  }
  /** Site Builder's header links, footer columns and announcements; null keeps the built-in ones. */
  chrome?: SiteChrome | null
  /** Manual payment methods checkout offers (PayPal, Wise…), with the payee details; empty when off. */
  manualMethods?: PublicManualMethod[]
  /** Country, currency, time zone, tax regime and financial-year month: India's on the platform; absent reads India. */
  region?: ReturnsRegion
  /** A store in Europe that can charge for delivery: its prices say that delivery is extra. */
  deliveryExtra?: boolean
}

// The server (app/layout.tsx → getSiteControls) always supplies initialConfig from the
// tenant's own DB, so this object is only the pre-hydration fallback for a stray client
// render with no SSR value. It must therefore carry NO platform state: reading the shared
// build-time NEXT_PUBLIC_ENABLE_* here would flash the platform's flags on a tenant, the
// same leak the identity block above already guards against. Neutral defaults only; gst
// stays on so prices render inclusive (a price-flash guard, not a platform value).
const DEFAULT_CONFIG: StoreConfig = {
  slug: null,
  identity: {
    // Blank, not the platform's: this shows for the instant before the server config
    // arrives, and a tenant must never flash another business's contact details.
    name: '',
    email: '',
    phone: '',
    web: '',
    logoUrl: '',
  },
  flags: {
    razorpayEnabled: false,
    upiEnabled: false,
    codEnabled: true,
    bankTransferEnabled: false,
    razorpayBankTransferEnabled: false,
    manualPaymentsEnabled: false,
    gstEnabled: true,
    ondeviceSummaryEnabled: false,
    ondeviceFinetuneEnabled: false,
    ondeviceSummaryDesktopEnabled: false,
    ondeviceSummaryMobileEnabled: false,
    ondeviceFinetuneDesktopEnabled: false,
    ondeviceFinetuneMobileEnabled: false,
    aiStorefrontEnabled: false,
    digitalProductsEnabled: true,
    subscriptionsEnabled: true,
    vaultDownloadsEnabled: false,
    poweredBy: false,
  },
  orderAutoCancelMinutes: 10,
  storefront: {
    featuredLimit: 8,
    newArrivalsLimit: 4,
    // No default trade line: the flagship's ("Hardware & Tools") was being shown
    // by every tenant whatever they sell. Blank until the store's own value loads.
    metaTagline: '',
  },
}

interface StoreConfigContextValue {
  config: StoreConfig
  loaded: boolean
}

const StoreConfigContext = createContext<StoreConfigContextValue | null>(null)

export function StoreConfigProvider({ children, initialConfig }: { children: ReactNode; initialConfig?: StoreConfig }) {
  const [config, setConfig] = useState<StoreConfig>(initialConfig ?? DEFAULT_CONFIG)
  const [loaded, setLoaded] = useState(!!initialConfig)

  useEffect(() => {
    // Always fetch /api/store-config once on mount. When SSR already provided
    // initialConfig we start with the correct value (no price/GST flash), and
    // this background fetch catches any toggle changed AFTER the page was
    // server-rendered — updating state only if a value actually differs, so an
    // unchanged config never triggers a re-render or flicker.
    let active = true
    fetch('/api/store-config')
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active || !data) return
        setConfig(prev => {
          const next: StoreConfig = {
            slug: data.slug ?? prev.slug,
            identity: { ...prev.identity, ...(data.identity || {}) },
            flags: { ...prev.flags, ...(data.flags || {}) },
            orderAutoCancelMinutes: data.orderAutoCancelMinutes ?? prev.orderAutoCancelMinutes,
            storefront: { ...prev.storefront, ...(data.storefront || {}) },
            chrome: prev.chrome,
            ecomOrigin: prev.ecomOrigin,
            storefrontOrigin: prev.storefrontOrigin,
            manualMethods: Array.isArray(data.manualMethods) ? data.manualMethods : prev.manualMethods,
            // The public answer doesn't say whether the admin hears of parcels on their way back; the page did.
            region: data.region && typeof data.region.currency === 'string' ? { ...data.region, ...(prev.region?.returnLegs ? { returnLegs: true } : {}) } : prev.region,
            deliveryExtra: data.deliveryExtra ?? prev.deliveryExtra,
          }
          // Only replace state if something actually changed — avoids a needless
          // re-render (and any flicker) when SSR and the API agree.
          return JSON.stringify(next) === JSON.stringify(prev) ? prev : next
        })
        setLoaded(true)
      })
      .catch(() => {
        /* keep initial/defaults */
      })
    return () => {
      active = false
    }
  }, [])

  return <StoreConfigContext.Provider value={{ config, loaded }}>{children}</StoreConfigContext.Provider>
}

/** The platform's preview of a store that doesn't run yet: the defaults in that store's region, nothing fetched. */
export function StorePreviewConfig({ region, children }: { region: NonNullable<StoreConfig['region']>; children: ReactNode }) {
  const value = useMemo(() => ({ config: { ...DEFAULT_CONFIG, region }, loaded: true }), [region])
  return <StoreConfigContext.Provider value={value}>{children}</StoreConfigContext.Provider>
}

export function useStoreConfig(): StoreConfig {
  const ctx = useContext(StoreConfigContext)
  return ctx ? ctx.config : DEFAULT_CONFIG
}

export function useStoreConfigState(): StoreConfigContextValue {
  const ctx = useContext(StoreConfigContext)
  return ctx ?? { config: DEFAULT_CONFIG, loaded: false }
}

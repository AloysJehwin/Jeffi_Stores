import { useTranslations } from 'next-intl'
import IconByName from './IconByName'
import { WithShopperPrice } from '@/components/visitor/ShopperPrice'
import ByRegion from '@/components/visitor/ByRegion'
import { honestTrustTiles, tileDefaultsFor } from '@/lib/catalog/homepage-sections'

export interface TrustStripItem {
  icon: string
  label: string
}

interface TrustStripProps {
  freeShippingThreshold: number
  items?: TrustStripItem[] | null
  codEnabled?: boolean
  flagshipCopy?: boolean
}

// The built-in tiles, translated; a label the store typed shows as written.
const BUILT_IN = new Map([
  ['Free delivery above {amount}', 'freeDelivery'],
  ['GST invoice on every order', 'gstInvoice'],
  ['10,000+ products in stock', 'productsInStock'],
  ['Cash on delivery available', 'cod'],
  ['Secure payments', 'securePayments'],
])

export default function TrustStrip({ freeShippingThreshold, items, codEnabled = true, flagshipCopy = true }: TrustStripProps) {
  const t = useTranslations('storefront.home.trust')
  // Labels keep the token; WithShopperPrice fills in the store's price, since this section renders on the server.
  const amount = '{amount}'
  const base = items && items.length > 0 ? items : ((tileDefaultsFor('trust_strip', flagshipCopy) ?? []) as unknown as TrustStripItem[])
  const tiles = honestTrustTiles(base, { freeShippingThreshold, codEnabled }).map(item => {
    const key = BUILT_IN.get(item.label)
    return {
      ...item,
      // i18n-keys: storefront.home.trust.*
      label: key ? t(key, { amount }) : item.label,
      gst: key === 'gstInvoice',
    }
  })

  // The built-in GST tile is Indian: stores abroad get the strip without it.
  const strip = <TrustTiles tiles={tiles} amount={freeShippingThreshold} />
  if (!tiles.some(tile => tile.gst)) return strip
  return <ByRegion india={strip} abroad={<TrustTiles tiles={tiles.filter(tile => !tile.gst)} amount={freeShippingThreshold} />} />
}

function TrustTiles({ tiles, amount }: { tiles: TrustStripItem[]; amount: number }) {
  // One row from sm up for up to 5 tiles, else two even rows; two columns on phones, a lone last tile spans both.
  const n = tiles.length
  if (!n) return null
  const cols = n <= 5 ? n : Math.ceil(n / 2)

  return (
    <div className="bg-surface-elevated border-b border-border-default">
      <div className="container mx-auto px-4">
        <div
          className="grid grid-cols-2 sm:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]"
          style={{ '--cols': cols } as React.CSSProperties}
        >
          {tiles.map((item, i) => (
            <div
              key={i}
              className={`flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 sm:justify-center min-w-0 border-border-default ${
                i % 2 ? 'max-sm:border-l' : ''
              } ${i >= 2 ? 'max-sm:border-t' : ''} ${n % 2 && i === n - 1 ? 'max-sm:col-span-2' : ''} ${
                i % cols ? 'sm:border-l' : ''
              } ${i >= cols ? 'sm:border-t' : ''}`}
            >
              <IconByName name={item.icon} className="w-5 h-5 text-accent-500 flex-shrink-0" />
              <span className="text-xs font-semibold text-foreground-secondary leading-tight min-w-0">
                <WithShopperPrice text={item.label} amount={amount} />
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

import { useTranslations } from 'use-intl'
import OrderAddressChange from '../account/OrderAddressChange'
import { countryUnder, townLine } from '../../lib/addressLines'
import { useStoreRegion } from '../../stores/regionStore'
import { BodySmall, Card, Heading, Text } from '../../ui'
import type { Order } from './shared'
import { ltr } from '../../i18n/bidi'

/** Where the order ships (or bills, for digital orders), and the address-change request. */
export function ShippingAddress({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const tr = useTranslations('mobile.orders')
  const a = order.shippingAddress!
  const home = useStoreRegion().country
  const country = countryUnder(a, home)
  return (
    <Card>
      <Heading className="mb-3">{order.isAllDigital ? tr('address.billing') : tr('address.shipping')}</Heading>
      <Text className="font-semibold text-foreground">{a.full_name}</Text>
      <BodySmall className="mt-1">{a.address_line1}</BodySmall>
      {!!a.address_line2 && <BodySmall>{a.address_line2}</BodySmall>}
      {!!a.landmark && <BodySmall>{tr('address.landmark', { landmark: a.landmark })}</BodySmall>}
      <BodySmall>
        {townLine(a, home)}
      </BodySmall>
      {!!country && <BodySmall>{country}</BodySmall>}
      <BodySmall className="mt-2">{tr('address.phone', { phone: ltr(a.phone) })}</BodySmall>
      <OrderAddressChange
        orderId={order.id}
        canChange={!!order.canChangeAddress && !order.isAllDigital}
        request={order.addressChange ?? null}
        currentAddress={a}
        onChanged={onChanged}
      />
    </Card>
  )
}

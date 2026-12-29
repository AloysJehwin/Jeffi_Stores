// eBay answers in their documented form (Fulfillment API getOrder/getOrders, TAX_BREAKDOWN), cut to what we read.

const amount = (value: string, currency: string) => ({ value, currency })

export function usOrder(over: Record<string, any> = {}) {
  return {
    orderId: '12-34567-89012',
    legacyOrderId: '123456789012-0',
    creationDate: '2026-12-20T09:15:00.000Z',
    lastModifiedDate: '2026-12-20T09:16:30.000Z',
    orderFulfillmentStatus: 'NOT_STARTED',
    orderPaymentStatus: 'PAID',
    sellerId: 'store_seller',
    buyer: { username: 'buyer_one', taxAddress: { stateOrProvince: 'CA', postalCode: '94105', countryCode: 'US' } },
    pricingSummary: {
      priceSubtotal: amount('49.80', 'USD'),
      deliveryCost: amount('12.00', 'USD'),
      tax: amount('5.41', 'USD'),
      total: amount('67.21', 'USD'),
    },
    cancelStatus: { cancelState: 'NONE_REQUESTED', cancelRequests: [] },
    paymentSummary: { totalDueSeller: amount('61.80', 'USD'), payments: [{ paymentStatus: 'PAID', amount: amount('67.21', 'USD') }], refunds: [] },
    totalFeeBasisAmount: amount('67.21', 'USD'),
    totalMarketplaceFee: amount('9.04', 'USD'),
    fulfillmentStartInstructions: [
      {
        fulfillmentInstructionsType: 'SHIP_TO',
        ebaySupportedFulfillment: false,
        shippingStep: {
          shippingServiceCode: 'StandardShippingFromOutsideUS',
          shipTo: {
            fullName: 'Pat Buyer',
            contactAddress: { addressLine1: '1 Market St', addressLine2: 'Apt 5', city: 'San Francisco', stateOrProvince: 'CA', postalCode: '94105', countryCode: 'US' },
            primaryPhone: { phoneNumber: '4155550100' },
            email: 'pat@example.com',
          },
        },
      },
    ],
    lineItems: [
      {
        lineItemId: '10001',
        legacyItemId: '110000000001',
        sku: 'SHIRTBLUEL',
        title: 'Cotton shirt blue L',
        quantity: 2,
        lineItemCost: amount('39.80', 'USD'),
        deliveryCost: { shippingCost: amount('12.00', 'USD') },
        total: amount('56.12', 'USD'),
        listingMarketplaceId: 'EBAY_US',
        purchaseMarketplaceId: 'EBAY_US',
        lineItemFulfillmentStatus: 'NOT_STARTED',
        variationAspects: [{ name: 'Color', value: 'Blue' }, { name: 'Size', value: 'L' }],
        lineItemFulfillmentInstructions: { shipByDate: '2026-12-24T07:59:59.000Z', guaranteedDelivery: false },
        ebayCollectAndRemitTaxes: [{ taxType: 'STATE_SALES_TAX', amount: amount('4.32', 'USD'), collectionMethod: 'NET', ebayReference: { name: 'EBAY_US_TAX_ID', value: 'US-TAX-1' } }],
      },
      {
        lineItemId: '10002',
        legacyItemId: '110000000002',
        sku: 'MUG01',
        title: 'Stoneware mug',
        quantity: 1,
        lineItemCost: amount('10.00', 'USD'),
        deliveryCost: { shippingCost: amount('0.00', 'USD') },
        total: amount('11.09', 'USD'),
        listingMarketplaceId: 'EBAY_US',
        lineItemFulfillmentStatus: 'NOT_STARTED',
        lineItemFulfillmentInstructions: { shipByDate: '2026-12-23T07:59:59.000Z' },
        ebayCollectAndRemitTaxes: [{ taxType: 'STATE_SALES_TAX', amount: amount('1.09', 'USD'), collectionMethod: 'NET', ebayReference: { name: 'EBAY_US_TAX_ID', value: 'US-TAX-1' } }],
      },
    ],
    ...over,
  }
}

export function deOrder(over: Record<string, any> = {}) {
  return {
    orderId: '23-45678-90123',
    creationDate: '2026-12-21T14:00:00.000Z',
    lastModifiedDate: '2026-12-21T14:00:05.000Z',
    orderFulfillmentStatus: 'NOT_STARTED',
    orderPaymentStatus: 'PAID',
    buyer: { username: 'kaeufer_zwei' },
    pricingSummary: { priceSubtotal: amount('29.95', 'EUR'), deliveryCost: amount('8.50', 'EUR'), tax: amount('7.31', 'EUR'), total: amount('45.76', 'EUR') },
    cancelStatus: { cancelState: 'NONE_REQUESTED', cancelRequests: [] },
    totalMarketplaceFee: amount('5.10', 'EUR'),
    fulfillmentStartInstructions: [
      {
        shippingStep: {
          shippingServiceCode: 'DE_StandardversandAusDemAusland',
          shipTo: { fullName: 'Kim Käufer', contactAddress: { addressLine1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' }, primaryPhone: { phoneNumber: '+49301234567' } },
        },
      },
    ],
    lineItems: [
      {
        lineItemId: '20001',
        legacyItemId: '220000000001',
        sku: 'SHIRTBLUEM',
        title: 'Baumwollhemd blau M',
        quantity: 1,
        lineItemCost: amount('29.95', 'EUR'),
        listingMarketplaceId: 'EBAY_DE',
        lineItemFulfillmentStatus: 'NOT_STARTED',
        lineItemFulfillmentInstructions: { shipByDate: '2026-12-26T22:59:59.000Z' },
        ebayCollectAndRemitTaxes: [{ taxType: 'VAT', amount: amount('7.31', 'EUR'), collectionMethod: 'NET', ebayReference: { name: 'IOSS', value: 'IM2760000742' } }],
      },
    ],
    ...over,
  }
}

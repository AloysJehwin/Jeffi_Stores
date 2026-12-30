import { NextRequest, NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatMoney } from '@jeffi/i18n'
import { z } from 'zod'
import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { sendOrderConfirmationEmail, sendNewOrderNotification } from '@/lib/email'
import { calculateGST, round2 } from '@/lib/catalog/gst'
import { recordImplicitSignal } from '@/lib/shared/ai-feedback'
import { resolveBuyNowItem, quoteShipping, validateCouponForUser, loadAddress } from '@/lib/orders/order-commit'
import { getFeatureFlags, getBusinessValues } from '@/lib/catalog/site-controls'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { lineExtraDays } from '@/lib/shipping/option-delivery'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'
import { getBusinessDiscountMap } from '@/lib/catalog/business-discount'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { verifyIntent } from '@/lib/orders/checkout-intent'
import { checkoutServiceability } from '@/lib/shipping/serviceability'
import { isInterStateOrder } from '@/lib/shipping/buyer-state'
import { attributionFromRequest, attachOrderAttribution, attachMetaClickIds, metaClicksFromRequest, adsConsentFromRequest } from '@/lib/orders/attribution'
import { afterOrderPlaced, placedOrderStatus } from '@/lib/orders/placement'
import { buyNowRefusal } from '@storefront/lib/shopper-messages'
import { withApiErrors } from '@storefront/lib/api-messages'
import { recordBankPayment } from '@/lib/payments/bank-transfer/placed'
import { recordManualPayment } from '@/lib/payments/manual-methods/placed'
import { getPublicManualMethods } from '@/lib/payments/manual-methods/settings'
import { insertOrderAddons, resolveLineAddons } from '@/lib/catalog/product-addons'
import { recordDeliverySpeed, sameDayForOrder } from '@/lib/shipping/same-day'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { entryNumber, regionFact } from '@/lib/numbering/entry-number'
import { newOrderNumber } from '@/lib/orders/order-number'
import { keepPageLocale } from '@/lib/i18n/page-locale'
import { roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'
import { taxOrder } from '@/lib/tax/order-tax'
import { recordBuyerTaxId } from '@/lib/orders/business-buyer'
import { placedAddress } from '@/lib/orders/placed-address'
import { addressCountryCode, countryNameFor } from '@/lib/shared/address-formats'
import { ShippingRefused, type ShippingRefusal } from '@/lib/shipping/zones'

const DirectItemSchema = z.object({
  productId: zUuid,
  variantId: zUuid.nullish(),
  subVariantId: zUuid.nullish(),
  qty: z.number().positive(),
  buyMode: z.string().nullish(),
  buyUnit: z.string().nullish(),
  addonIds: z.array(zUuid).max(40).nullish(),
})

const CreateDirectOrderSchema = z.object({
  // 'manual' is accepted only from the business (B2B) portal — a server check below
  // rejects it for the consumer storefront. Manual orders stay unpaid/pending (never
  // auto-confirmed), so they carry no free-order bypass.
  paymentMethod: z.enum(['razorpay', 'cod', 'manual', 'bank_transfer', 'manual_method']),
  // Which manual method (PayPal, Wise…) when paymentMethod is manual_method.
  manualMethodId: z.string().max(40).nullish(),
  item: DirectItemSchema.optional(),
  intent: z.string().nullish(),
  shippingAddress: z.any().optional(),
  notes: z.string().nullish(),
  couponId: z.string().nullish(),
  addressId: z.string().nullish(),
  // Shipping the client quoted + displayed. The server re-quotes authoritatively,
  // but falls back to this when the live quote is unavailable so the charged total
  // never silently diverges from what the customer saw.
  shippingAmount: z.number().nonnegative().nullish(),
  codFeeAmount: z.number().nonnegative().nullish(),
  deliverySpeed: z.enum(['standard', 'same_day', 'next_day']).nullish(),
})

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const flags = await getFeatureFlags()
    const isGSTEnabled = flags.gstEnabled
    const authUser = await authenticateUser(request)
    if (!authUser) {
      return NextResponse.json({ error: t('errors.checkout.unauthorized') }, { status: 401 })
    }

    const userId = authUser.userId

    const user = await queryOne('SELECT * FROM users WHERE id = $1', [userId])
    if (!user) {
      return NextResponse.json({ error: t('errors.order.userNotFound') }, { status: 404 })
    }

    const body = await request.json()
    const parsed = parseBody(CreateDirectOrderSchema, body)
    if (!parsed.ok) return parsed.response
    const { shippingAddress, notes, paymentMethod, couponId, addressId } = parsed.data
    const clientShipping = parsed.data.shippingAmount ?? null
    const clientCodFee = parsed.data.codFeeAmount ?? null
    const isRazorpayPayment = paymentMethod === 'razorpay'
    const isCod = paymentMethod === 'cod'
    const isManual = paymentMethod === 'manual'
    const isBank = paymentMethod === 'bank_transfer'
    const isManualMethod = paymentMethod === 'manual_method'

    // Server is authoritative on payment availability — never trust the client's method.
    if (isRazorpayPayment && !flags.razorpayEnabled) {
      return NextResponse.json({ error: t('errors.order.onlineUnavailable') }, { status: 422 })
    }
    if (isCod && !flags.codEnabled) {
      return NextResponse.json({ error: t('errors.order.codUnavailable') }, { status: 422 })
    }
    if (isBank && !flags.bankTransferEnabled) {
      return NextResponse.json({ error: t('errors.order.bankUnavailable') }, { status: 422 })
    }
    // Manual (contact-for-payment) is a B2B-only method. The consumer storefront must never
    // create a manual order — that was the free-order bypass. isBusiness comes from the
    // authenticated business session, not the client body.
    if (isManual && !authUser.isBusiness) {
      return NextResponse.json({ error: t('errors.order.noPaymentMethod') }, { status: 400 })
    }
    // A manual method must be on and still offered; the order keeps the copy the shopper chose from.
    const manualMethod = isManualMethod ? ((await getPublicManualMethods()).find(m => m.id === parsed.data.manualMethodId) ?? null) : null
    if (isManualMethod && !manualMethod) {
      return NextResponse.json({ error: t('manualPay.errors.unavailable') }, { status: 422 })
    }
    if (!isRazorpayPayment && !isCod && !isManual && !isBank && !isManualMethod) {
      return NextResponse.json({ error: t('errors.order.noPaymentMethod') }, { status: 400 })
    }

    // When an intent token is present, derive item from the server-signed intent
    // rather than trusting the raw client body — prevents qty/buyMode/buyUnit tampering.
    let item = parsed.data.item
    if (parsed.data.intent) {
      const intentData = await verifyIntent(parsed.data.intent)
      if (!intentData) {
        return NextResponse.json({ error: t('errors.order.invalidCheckoutIntent') }, { status: 400 })
      }
      if (intentData.mode === 'cart') {
        return NextResponse.json({ error: t('errors.order.useCartRoute') }, { status: 400 })
      }
      item = {
        productId: intentData.productId,
        variantId: intentData.variantId ?? undefined,
        subVariantId: intentData.subVariantId ?? undefined,
        qty: intentData.qty,
        buyMode: intentData.buyMode ?? undefined,
        buyUnit: intentData.buyUnit ?? undefined,
        addonIds: intentData.addonIds ?? undefined,
      }
    }

    if (!item || !item.productId || !item.qty) {
      return NextResponse.json({ error: t('errors.order.itemRequired') }, { status: 400 })
    }

    const existingUnpaidOrder = await queryOne(
      `SELECT o.id, o.order_number FROM orders o
       INNER JOIN payments p ON p.order_id = o.id AND p.payment_gateway = 'razorpay'
       WHERE o.user_id = $1 AND o.payment_status = 'unpaid' AND o.status = 'pending'
       ORDER BY o.created_at DESC LIMIT 1`,
      [userId]
    )

    if (existingUnpaidOrder) {
      return NextResponse.json(
        {
          error: t('errors.order.unpaid'),
          existingOrderId: existingUnpaidOrder.id,
          existingOrderNumber: existingUnpaidOrder.order_number,
        },
        { status: 409 }
      )
    }

    const resolved = await resolveBuyNowItem({
      productId: String(item.productId),
      variantId: item.variantId ?? null,
      subVariantId: item.subVariantId ?? null,
      qty: Number(item.qty),
      buyMode: item.buyMode ?? undefined,
      buyUnit: item.buyUnit ?? null,
      addonIds: item.addonIds ?? null,
      checkStock: true,
      checkQuantity: true,
      gstEnabled: isGSTEnabled,
    })
    if (!resolved.ok) return NextResponse.json({ error: await buyNowRefusal(resolved.error, t) }, { status: 400 })
    // The page showed the price of another unit (a piece, of what is sold by the box now): it starts again.
    if (item.buyMode && item.buyMode !== resolved.item.buyMode) {
      return NextResponse.json({ error: t('errors.payment.cartChanged'), code: 'CART_CHANGED' }, { status: 409 })
    }

    const product = await queryOne<any>(`SELECT p.*, p.gst_percentage, p.hsn_code FROM products p WHERE p.id = $1`, [
      resolved.item.productId,
    ])
    if (!product) {
      return NextResponse.json({ error: t('errors.order.productNotFound') }, { status: 404 })
    }
    // Digital lines are granted only by the online-payment commit (draft → verify), never here.
    if (product.is_digital === true) {
      return NextResponse.json({ error: t('errors.order.digitalOnline') }, { status: 400 })
    }

    // COD is not available for products flagged is_cod_allowed=false.
    if (isCod && product.is_cod_allowed === false) {
      return NextResponse.json(
        {
          error: t('errors.order.codNotAvailable', { products: product.name }),
          codBlockedProductIds: [product.id],
        },
        { status: 422 }
      )
    }

    const variant = resolved.item.variantId
      ? await queryOne<any>('SELECT * FROM product_variants WHERE id = $1', [resolved.item.variantId])
      : null
    const subVariant = resolved.item.subVariantId
      ? await queryOne<any>('SELECT sub_variant_name, sku, mrp FROM product_sub_variants WHERE id = $1', [resolved.item.subVariantId])
      : null
    // The line is named as in an order from the cart: option and size.
    const chosen = [variant?.variant_name, subVariant?.sub_variant_name].filter(Boolean)
    const lineName = [product.name, ...chosen].join(' - ')
    const lineSku = subVariant?.sku || variant?.sku || product.sku

    const unitPrice = resolved.item.price
    const qty = resolved.item.qty

    // The order is placed and priced in the store's currency.
    const region = await getStoreRegion()
    const itemTotal = roundStoreMoney(unitPrice * qty, region.currency)
    const subtotal = itemTotal
    const minOrderSetting = await queryOne(`SELECT value FROM site_settings WHERE key = 'min_order_amount'`, [])
    const minOrderAmount = minOrderSetting ? parseFloat(minOrderSetting.value) || 0 : 0
    if (minOrderAmount > 0 && subtotal < minOrderAmount) {
      const amount = formatMoney(minOrderAmount, {
        currency: region.currency,
        fractionDigits: Number.isInteger(minOrderAmount) ? 0 : 2,
        locale: await getLocale().catch(() => undefined),
      })
      return NextResponse.json({ error: t('errors.order.minOrder', { amount }) }, { status: 400 })
    }

    let appliedDiscount = 0
    if (couponId) {
      const result = await validateCouponForUser({ couponId, userId, subtotal })
      if (result.ok) appliedDiscount = result.appliedDiscount
    }

    let businessDiscountAmount = 0
    const bizDiscountMap = await getBusinessDiscountMap(userId)
    if (product.category_id && Object.keys(bizDiscountMap).length > 0) {
      const pct = bizDiscountMap[product.category_id] ?? 0
      if (pct > 0) {
        businessDiscountAmount = roundStoreMoney((subtotal * pct) / 100, region.currency)
      }
    }

    const destinationPin = String(shippingAddress?.postalCode || shippingAddress?.postal_code || '')
    const destinationCountry = addressCountryCode(shippingAddress, region.country)
    // Every order here ships (digital lines are refused above), abroad at its address's zone price: one without an
    // address would skip the zones and take the browser's figure.
    if (!region.isIndia && !shippingAddress) {
      return NextResponse.json({ error: t('checkoutScreen.problem.selectAddress') }, { status: 400 })
    }
    // Outside India the store's zones decide every delivery address, one without a postcode too (Hong Kong has none).
    const delivers = destinationPin !== '' || (!region.isIndia && !!shippingAddress)
    const refusalText = (reason: ShippingRefusal) =>
      reason === 'weight' ? t('zones.tooHeavy') : reason === 'area' ? t('zones.areaNotServed') : t('zones.countryNotServed')
    // Serviceability gate: the buyer's pincode must be one the store's carrier actually delivers to.
    // The rate endpoint quotes a charge even for unserviceable pins, so this is checked
    // explicitly and authoritatively here — never trust the client's shown quote.
    if (delivers) {
      const service = await checkoutServiceability(destinationPin, { cod: !!isCod, country: destinationCountry })
      if (!service.serviceable) {
        return NextResponse.json(
          { error: region.isIndia ? t('errors.order.pinNotServiceable') : refusalText(service.miss ?? 'country'), unserviceable: true },
          { status: 422 }
        )
      }
      if (isCod && !service.cod) {
        return NextResponse.json(
          { error: t('errors.order.codNotAtPin') },
          { status: 422 }
        )
      }
    }
    // Authoritative server re-quote (with the correct COD flag). If the live quote
    // is unavailable (Delhivery timeout/error → 0) but the client displayed a
    // shipping amount, fall back to that so the charged total matches the shown
    // total instead of silently dropping shipping to 0.
    let quoted = { shipping: 0, codFee: 0 }
    if (delivers) {
      try {
        quoted = await quoteShipping({
          destinationPin,
          country: destinationCountry,
          items: [
            {
              productId: resolved.item.productId,
              variantId: resolved.item.variantId,
              subVariantId: resolved.item.subVariantId,
              quantity: resolved.item.qty,
              buyUnit: resolved.item.buyUnit,
            },
          ],
          subtotal,
          isCod,
        })
      } catch (err) {
        // Only a store outside India gets here (India answers 0): a parcel its zone can't take is refused, anything else fails.
        if (err instanceof ShippingRefused) return NextResponse.json({ error: refusalText(err.reason), unserviceable: true }, { status: 422 })
        throw err
      }
    }
    // Outside India the zone's price is final, 0 included.
    const quoteResolved = quoted.shipping > 0 || (!region.isIndia && delivers)
    // Same-day is re-checked now (cut-off, stock, lane) and its price replaces the standard charge.
    const sameDay = await sameDayForOrder(
      parsed.data.deliverySpeed,
      String(destinationPin || ''),
      [{ productId: resolved.item.productId, variantId: resolved.item.variantId, subVariantId: resolved.item.subVariantId, quantity: resolved.item.qty, buyUnit: resolved.item.buyUnit }],
      isCod
    )
    if (sameDay && !sameDay.available) {
      return NextResponse.json({ error: t('errors.order.sameDayUnavailable'), sameDayUnavailable: true }, { status: 409 })
    }
    const appliedShipping = sameDay?.available
      ? sameDay.charge
      : quoteResolved
        ? quoted.shipping
        : clientShipping != null
          ? roundStoreMoney(clientShipping, region.currency)
          : 0
    const appliedCodFee = !isCod ? 0 : quoteResolved ? quoted.codFee : clientCodFee != null ? roundStoreMoney(clientCodFee, region.currency) : 0

    const gstRate = parseFloat(product.gst_percentage || '0')

    let taxAmount = 0
    let orderTaxableAmount = 0
    let orderCgst = 0
    let orderSgst = 0
    let orderIgst = 0
    let isIGST = false

    if (isGSTEnabled) {
      const sellerStateCode = (await getBusinessValues()).businessStateCode
      isIGST = isInterStateOrder({ state: shippingAddress?.state, postal_code: destinationPin }, sellerStateCode)
      const gst = calculateGST(itemTotal, gstRate, isIGST)
      taxAmount = gst.totalTax
      orderTaxableAmount = round2(gst.taxableAmount)
      orderCgst = round2(gst.cgst)
      orderSgst = round2(gst.sgst)
      orderIgst = round2(gst.igst)
    } else {
      // GST off ⇒ unitPrice is already the ex-GST price ⇒ no embedded tax.
      taxAmount = 0
    }

    // INR keeps the plain sum; other currencies add amounts at their minor unit (whole yen).
    const money = (n: number) => roundStoreLine(n, region.currency)
    const total = money(
      Math.max(0, subtotal - money(appliedDiscount) - money(businessDiscountAmount) + money(appliedShipping) + money(appliedCodFee))
    )
    const orderNumber = await entryNumber('order', {
      channel: 'online',
      payment: isCod ? 'cod' : 'prepaid',
      region: regionFact(shippingAddress?.state, region.isIndia),
      items: 1,
    }, newOrderNumber)

    const _eddPin = String(destinationPin || '')
    const [_option] = await loadOptionDelivery([{ variantId: resolved.item.variantId, subVariantId: resolved.item.subVariantId }])
    const _edd = await resolveCheckoutEdd({
      pin: _eddPin,
      store: await getBusinessValues(),
      handlingDays: Number(product.handling_days ?? 0),
      extraDays: lineExtraDays(product.extra_delivery_days, _option),
      country: destinationCountry,
    })

    const attribution = attributionFromRequest(request)
    const adsConsent = adsConsentFromRequest(request)
    const lineAddons = await resolveLineAddons(
      [{ productId: resolved.item.productId, variantId: resolved.item.variantId, subVariantId: resolved.item.subVariantId, addonIds: resolved.item.addonIds ?? [], quantity: resolved.item.qty, buyMode: resolved.item.buyMode }],
      isGSTEnabled
    )
    const order = await withTransaction(async client => {
      let shippingAddressId = null
      let billingAddressId = null
      let shippingAddressSnapshot = null

      if (shippingAddress) {
        const fullName =
          shippingAddress.fullName || `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Customer'
        const phone = shippingAddress.phone || user.phone || '0000000000'

        // Abroad the same street, city and postcode can be in another country.
        const existingAddress = await client.query(
          `SELECT * FROM addresses WHERE user_id = $1 AND address_line1 = $2 AND city = $3 AND postal_code = $4${region.isIndia ? '' : ' AND country_code = $5'} ORDER BY is_default DESC, created_at DESC`,
          region.isIndia
            ? [userId, shippingAddress.addressLine1, shippingAddress.city, shippingAddress.postalCode]
            : [userId, shippingAddress.addressLine1, shippingAddress.city, shippingAddress.postalCode, destinationCountry]
        )

        const placed = placedAddress(existingAddress.rows, shippingAddress)
        if (placed) {
          shippingAddressId = placed.id
          billingAddressId = placed.id
          shippingAddressSnapshot = placed.copy
        } else {
          const addressResult = await client.query(
            `INSERT INTO addresses (user_id, address_type, full_name, phone, address_line1, address_line2, landmark, city, state, postal_code, country, is_default, country_code)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
            [
              userId,
              'both',
              fullName,
              phone,
              shippingAddress.addressLine1,
              shippingAddress.addressLine2 || null,
              shippingAddress.landmark || null,
              shippingAddress.city,
              shippingAddress.state,
              shippingAddress.postalCode,
              shippingAddress.country || countryNameFor(region.country),
              false,
              destinationCountry,
            ]
          )
          if (addressResult.rows[0]) {
            shippingAddressId = addressResult.rows[0].id
            billingAddressId = addressResult.rows[0].id
            shippingAddressSnapshot = addressResult.rows[0]
          }
        }
      }

      let addrSnapshot: object | null = null
      if (shippingAddressId) {
        const addrRow = await client.query(
          'SELECT full_name, phone, address_line1, address_line2, landmark, city, state, postal_code, country, country_code FROM addresses WHERE id = $1',
          [shippingAddressId]
        )
        addrSnapshot = addrRow.rows[0] || null
      }

      const orderResult = await client.query(
        `INSERT INTO orders (order_number, user_id, customer_email, customer_phone, customer_name, status, payment_status, payment_mode, subtotal, discount_amount, business_discount_amount, tax_amount, shipping_amount, total_amount, shipping_address_id, billing_address_id, notes, taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst, order_type, shipping_address_snapshot, billing_address_snapshot, estimated_delivery_date, cod_fee_amount, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, 'direct', $23, $24, $25, $26, $27)
         RETURNING *`,
        [
          orderNumber,
          userId,
          user.email,
          user.phone,
          `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Customer',
          'pending',
          isCod ? 'cod_pending' : isBank || isManualMethod ? 'pending' : 'unpaid',
          isCod ? 'cod' : isManual ? 'manual' : isBank ? 'bank_transfer' : isManualMethod ? 'manual_method' : 'razorpay',
          subtotal,
          roundStoreMoney(appliedDiscount, region.currency),
          roundStoreMoney(businessDiscountAmount, region.currency),
          round2(taxAmount),
          money(appliedShipping),
          total,
          shippingAddressId,
          billingAddressId,
          notes || null,
          isGSTEnabled ? orderTaxableAmount : 0,
          isGSTEnabled ? orderCgst : 0,
          isGSTEnabled ? orderSgst : 0,
          isGSTEnabled ? orderIgst : 0,
          isIGST,
          shippingAddressSnapshot
            ? JSON.stringify(shippingAddressSnapshot)
            : addrSnapshot
              ? JSON.stringify(addrSnapshot)
              : null,
          shippingAddressSnapshot
            ? JSON.stringify(shippingAddressSnapshot)
            : addrSnapshot
              ? JSON.stringify(addrSnapshot)
              : null,
          _edd,
          roundStoreMoney(appliedCodFee, region.currency),
          region.currency,
        ]
      )

      const createdOrder = orderResult.rows[0]
      if (sameDay?.available) await recordDeliverySpeed(client, createdOrder.id, sameDay)

      let gstForItem = null
      if (isGSTEnabled) {
        gstForItem = calculateGST(itemTotal, gstRate, isIGST)
      }
      const itemTaxAmount = isGSTEnabled && gstForItem ? gstForItem.totalTax : taxAmount

      // Product-level discount: discount_pct is on the product, shared across all variants
      const productDiscPct = Number(product.discount_pct ?? 0)
      const mrpUnitPrice = productDiscPct > 0 ? unitPrice / (1 - productDiscPct / 100) : unitPrice
      const itemProductDiscount = productDiscPct > 0 ? roundStoreMoney((mrpUnitPrice - unitPrice) * qty, region.currency) : 0
      const totalItemDiscount = roundStoreMoney(businessDiscountAmount + itemProductDiscount, region.currency)

      const mrp = subVariant?.mrp ?? variant?.mrp ?? product.mrp
      const itemMrp = mrp != null ? Number(mrp) : null

      const inserted = await client.query(
        `INSERT INTO order_items (order_id, product_id, variant_id, product_name, product_sku, variant_name, quantity, unit_price, total_price, discount_amount, tax_amount, hsn_code, gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount, buy_mode, buy_unit, mrp, is_digital, is_returnable, sub_variant_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
         RETURNING id`,
        [
          createdOrder.id,
          item.productId,
          resolved.item.variantId,
          lineName,
          lineSku,
          chosen.join(' / ') || null,
          qty,
          unitPrice,
          itemTotal,
          totalItemDiscount,
          round2(itemTaxAmount),
          isGSTEnabled ? product.hsn_code || null : null,
          isGSTEnabled ? gstRate : null,
          isGSTEnabled && gstForItem ? gstForItem.taxableAmount : 0,
          isGSTEnabled && gstForItem ? gstForItem.cgst : 0,
          isGSTEnabled && gstForItem ? gstForItem.sgst : 0,
          isGSTEnabled && gstForItem ? gstForItem.igst : 0,
          resolved.item.buyMode,
          resolved.item.buyUnit,
          itemMrp,
          product.is_digital === true,
          product.is_digital !== true,
          resolved.item.subVariantId,
        ]
      )
      const added = await insertOrderAddons(client, {
        orderId: createdOrder.id, orderItemIds: [inserted.rows[0]?.id], lines: lineAddons, gstEnabled: isGSTEnabled, isIgst: isIGST,
      })
      if (added.amount > 0) {
        createdOrder.total_amount = String(roundStoreMoney(Number(createdOrder.total_amount) + added.amount, region.currency))
        createdOrder.addons_amount = String(added.amount)
      }
      const taxed = await taxOrder(client, createdOrder.id)
      if (taxed) Object.assign(createdOrder, taxed, { total_amount: String(taxed.total_amount) })
      await recordBuyerTaxId(client, createdOrder.id, user, region.country)

      if (couponId && appliedDiscount > 0) {
        await client.query(
          `INSERT INTO coupon_usage (coupon_id, user_id, order_id, discount_amount) VALUES ($1, $2, $3, $4)`,
          [couponId, userId, createdOrder.id, roundStoreMoney(appliedDiscount, region.currency)]
        )
        await client.query(`UPDATE coupons SET times_used = times_used + 1 WHERE id = $1`, [couponId])
      }

      if (isBank) await recordBankPayment(client, createdOrder)
      if (manualMethod) await recordManualPayment(client, createdOrder, manualMethod)

      await attachOrderAttribution(client, createdOrder.id, attribution, adsConsent)
      await attachMetaClickIds(client, createdOrder.id, metaClicksFromRequest(request))

      return createdOrder
    })

    const orderItems = [
      {
        order_id: order.id,
        product_id: item.productId,
        product_name: lineName,
        product_sku: lineSku,
        quantity: qty,
        unit_price: unitPrice,
        total_price: itemTotal,
        buy_mode: resolved.item.buyMode,
        buy_unit: resolved.item.buyUnit,
      },
    ]

    await keepPageLocale(userId, request)
    if (isCod || isBank || isManualMethod) {
      // COD and bank transfer confirm on placement (payment comes later).
      // Mirrors the cart path (orders/create). Razorpay confirms only after HMAC verify.
      const placed = await placedOrderStatus()
      await query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [order.id, placed])
      order.status = placed
      if (placed === 'confirmed') void afterOrderPlaced(order.id)
      sendOrderConfirmationEmail(user.email, order, orderItems).catch(() => {})
      sendNewOrderNotification(order, orderItems, user).catch(() => {})
    }

    recordImplicitSignal(userId, item.productId, 'purchased').catch(() => {})

    return NextResponse.json({
      message: t('errors.order.created'),
      order: {
        id: order.id,
        orderNumber: order.order_number,
        total: order.total_amount,
        status: order.status,
      },
      requiresPayment: isRazorpayPayment,
    })
  } catch (err) {
    return NextResponse.json({ error: t('errors.checkout.serverError') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)

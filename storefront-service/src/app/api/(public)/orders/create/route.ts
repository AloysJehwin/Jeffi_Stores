import { NextRequest, NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatMoney } from '@jeffi/i18n'
import { z } from 'zod'
import { query, queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { sendOrderConfirmationEmail, sendNewOrderNotification } from '@/lib/email'
import { calculateGST, round2 } from '@/lib/catalog/gst'
import { logActivity } from '@/lib/shared/activity'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { recordImplicitSignalsForProducts } from '@/lib/shared/ai-feedback'
import { quoteShipping, validateCouponForUser } from '@/lib/orders/order-commit'
import { getFeatureFlags, getBusinessValues } from '@/lib/catalog/site-controls'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { lineExtraDays } from '@/lib/shipping/option-delivery'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'
import { getBusinessDiscountMap } from '@/lib/catalog/business-discount'
import { createDraftInvoice } from '@/lib/documents/invoice'
import { parseBody, zNonEmpty } from '@/lib/shared/validate'
import { sendOrderConfirmedSMS } from '@/lib/shared/sms'
import { checkoutServiceability } from '@/lib/shipping/serviceability'
import { isInterStateOrder } from '@/lib/shipping/buyer-state'
import { attributionFromRequest, attachOrderAttribution, attachMetaClickIds, metaClicksFromRequest, adsConsentFromRequest } from '@/lib/orders/attribution'
import { afterOrderPlaced, checkoutStockError, placedOrderStatus } from '@/lib/orders/placement'
import { shopperMessage } from '@storefront/lib/shopper-messages'
import { cartLimitError } from '@/lib/orders/cart-limit'
import { OPTION_HOLDS_SQL } from '@/lib/orders/cart-options'
import { refreshCartPrices } from '@/lib/orders/cart-prices'
import { withApiErrors } from '@storefront/lib/api-messages'
import { recordBankPayment } from '@/lib/payments/bank-transfer/placed'
import { recordManualPayment } from '@/lib/payments/manual-methods/placed'
import { getPublicManualMethods } from '@/lib/payments/manual-methods/settings'
import { cartLineAddonInput, insertOrderAddons, resolveLineAddons } from '@/lib/catalog/product-addons'
import { recordDeliverySpeed, sameDayForOrder } from '@/lib/shipping/same-day'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { entryNumber, regionFact } from '@/lib/numbering/entry-number'
import { newOrderNumber } from '@/lib/orders/order-number'
import { keepPageLocale } from '@/lib/i18n/page-locale'
import { cartLineTotal, cartLineUnitPrice } from '@/lib/orders/cart-line-price'
import { roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'
import { taxOrder } from '@/lib/tax/order-tax'
import { recordBuyerTaxId } from '@/lib/orders/business-buyer'
import { placedAddress } from '@/lib/orders/placed-address'
import { unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { addressCountryCode, countryNameFor } from '@/lib/shared/address-formats'
import { ShippingRefused, type ShippingRefusal } from '@/lib/shipping/zones'
import { plainPrice } from '@/components/visitor/prices'

const CreateOrderSchema = z.object({
  // 'manual' is accepted only from the business (B2B) portal — a server check below
  // rejects it for the consumer storefront. Manual orders stay unpaid/pending (never
  // auto-confirmed), so they carry no free-order bypass.
  paymentMethod: z.enum(['razorpay', 'cod', 'manual', 'bank_transfer', 'manual_method']),
  // Which manual method (PayPal, Wise…) when paymentMethod is manual_method.
  manualMethodId: z.string().max(40).nullish(),
  shippingAddress: z.any().optional(),
  notes: z.string().nullish(),
  couponId: z.string().nullish(),
  // Client-quoted shipping; server re-quotes authoritatively and falls back to
  // this only when the live quote is unavailable (see below).
  shippingAmount: z.number().nonnegative().nullish(),
  // Client-quoted COD handling fee (shown as its own line at checkout). Server
  // re-quotes; this is the fallback when the live quote is unavailable.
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
    const parsed = parseBody(CreateOrderSchema, body)
    if (!parsed.ok) return parsed.response
    const { shippingAddress, notes, paymentMethod, couponId } = parsed.data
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

    const cartUserId = userId

    // What is charged is what the page showed: one opened while a line was a piece is told once, and starts again.
    const madePacks = await refreshCartPrices(cartUserId, isGSTEnabled)
    if (madePacks) return NextResponse.json({ error: t('errors.payment.cartChanged'), code: 'CART_CHANGED' }, { status: 409 })
    const cartItems = await queryMany(
      `
      SELECT
        ci.*,
        (SELECT pu.factor FROM product_units pu
          WHERE ${unitScopeSql('pu', 'ci.product_id', 'ci.variant_id', 'ci.sub_variant_id')}
            AND pu.unit = ci.buy_mode AND ci.buy_mode <> 'unit'
          LIMIT 1) AS unit_factor,
        ${OPTION_HOLDS_SQL} AS option_holds,
        json_build_object(
          'id', p.id, 'name', p.name, 'sku', p.sku,
          'base_price', p.base_price, 'price_ex_gst', p.price_ex_gst,
          'gst_percentage', p.gst_percentage, 'hsn_code', p.hsn_code,
          'stock_status', p.stock_status, 'inventory_quantity', p.inventory_quantity,
          'is_active', p.is_active,
          'is_cod_allowed', p.is_cod_allowed,
          'category_id', p.category_id, 'discount_pct', p.discount_pct,
          'extra_delivery_days', p.extra_delivery_days,
          'handling_days', p.handling_days,
          'weight_grams', p.weight_grams, 'package_type', p.package_type,
          'length_cm', p.length_cm, 'breadth_cm', p.breadth_cm, 'height_cm', p.height_cm,
          'is_digital', COALESCE(p.is_digital, FALSE)
        ) AS products,
        CASE WHEN ci.variant_id IS NOT NULL THEN
          json_build_object(
            'id', pv.id, 'variant_name', pv.variant_name, 'sku', pv.sku,
            'price', pv.price, 'price_ex_gst', pv.price_ex_gst,
            'stock_status', pv.stock_status, 'inventory_quantity', pv.inventory_quantity,
            'discount_pct', pv.discount_pct,
            'weight_grams', pv.weight_grams, 'package_type', pv.package_type,
            'length_cm', pv.length_cm, 'breadth_cm', pv.breadth_cm, 'height_cm', pv.height_cm
          )
        ELSE NULL END AS variant,
        CASE WHEN ci.sub_variant_id IS NOT NULL THEN
          json_build_object(
            'id', psv.id, 'sub_variant_name', psv.sub_variant_name, 'sku', psv.sku,
            'price', psv.price, 'price_ex_gst', psv.price_ex_gst,
            'stock_status', psv.stock_status, 'inventory_quantity', psv.inventory_quantity,
            'discount_pct', psv.discount_pct,
            'weight_grams', psv.weight_grams, 'package_type', psv.package_type,
            'length_cm', psv.length_cm, 'breadth_cm', psv.breadth_cm, 'height_cm', psv.height_cm
          )
        ELSE NULL END AS sub_variant
      FROM cart_items ci
      LEFT JOIN products p ON ci.product_id = p.id
      LEFT JOIN product_variants pv ON ci.variant_id = pv.id
      LEFT JOIN product_sub_variants psv ON ci.sub_variant_id = psv.id
      WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = FALSE
    `,
      [cartUserId]
    )

    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json({ error: t('errors.checkout.cartEmpty') }, { status: 400 })
    }

    const inactiveItems = cartItems.filter((item: any) => item.products?.is_active === false || item.option_holds === false)
    if (inactiveItems.length > 0) {
      const names = inactiveItems.map((item: any) => item.products?.name || t('errors.order.unknownItem')).join(', ')
      return NextResponse.json(
        {
          error: t('errors.order.itemsUnavailable', { products: names }),
          inactiveProductIds: inactiveItems.map((item: any) => item.product_id),
        },
        { status: 422 }
      )
    }

    const limitError = await cartLimitError(cartItems)
    if (limitError) return NextResponse.json({ error: shopperMessage(limitError, t) }, { status: 409 })

    // Orders go straight to processing with stock checks: never take an order the shelves can't fill.
    const stockError = await checkoutStockError(
      cartItems.map((item: any) => ({
        product_id: item.product_id,
        variant_id: item.variant_id,
        sub_variant_id: item.sub_variant_id,
        quantity: item.quantity,
        buy_unit: item.buy_unit,
        product_name: item.products?.name,
        variant_name: item.sub_variant?.sub_variant_name || item.variant?.variant_name,
        is_digital: item.products?.is_digital,
      }))
    )
    if (stockError) return NextResponse.json({ error: shopperMessage(stockError, t) }, { status: 409 })

    // Digital lines are granted only by the online-payment commit (draft → verify), which this
    // place-then-pay route never reaches — so it takes no digital line on any payment method.
    if (cartItems.some((item: any) => item.products?.is_digital === true)) {
      return NextResponse.json({ error: t('errors.order.digitalOnline') }, { status: 400 })
    }

    if (isCod) {
      const codBlockedItems = cartItems.filter((item: any) => item.products?.is_cod_allowed === false)
      if (codBlockedItems.length > 0) {
        const names = codBlockedItems.map((item: any) => item.products?.name || t('errors.order.unknownItem')).join(', ')
        return NextResponse.json(
          {
            error: t('errors.order.codNotAvailable', { products: names }),
            codBlockedProductIds: codBlockedItems.map((item: any) => item.product_id),
          },
          { status: 422 }
        )
      }
    }

    // The order is placed, priced and summarised in the store's currency.
    const region = await getStoreRegion()
    // A line is charged as the cart and order-commit price it: GST off is the ex-GST price times the unit's factor.
    const lineUnitPrice = (item: any): number => cartLineUnitPrice(item, isGSTEnabled, region.currency)
    // INR keeps plain products and sums; other currencies round them at their minor unit (whole yen).
    const money = (n: number) => roundStoreLine(n, region.currency)
    const subtotal: number = money(
      cartItems.reduce((sum: number, item: any) => sum + cartLineTotal(item, isGSTEnabled, region.currency), 0)
    )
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

    let businessDiscountAmount = 0
    const bizDiscountMap = await getBusinessDiscountMap(userId)
    if (Object.keys(bizDiscountMap).length > 0) {
      for (const item of cartItems) {
        const catId = (item as any).products?.category_id
        const pct = catId ? (bizDiscountMap[catId] ?? 0) : 0
        if (pct > 0) {
          const linePrice = lineUnitPrice(item)
          businessDiscountAmount += (linePrice * parseFloat((item as any).quantity) * pct) / 100
        }
      }
      businessDiscountAmount = roundStoreMoney(businessDiscountAmount, region.currency)
    }

    const taxAmount = !isGSTEnabled
      ? 0
      : cartItems.reduce((sum: number, item: any) => {
          const lineTotal = lineUnitPrice(item) * parseFloat(item.quantity)
          const gstRate = parseFloat(item.products.gst_percentage || '0')
          return sum + (lineTotal - lineTotal / (1 + gstRate / 100))
        }, 0)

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
    // Server re-quotes with the correct COD flag; fall back to the client-quoted
    // amount when the live quote is unavailable so the charged total matches what
    // the customer saw instead of silently dropping shipping to 0.
    let quote = { shipping: 0, codFee: 0 }
    if (delivers) {
      try {
        quote = await quoteShipping({
          destinationPin,
          country: destinationCountry,
          items: cartItems.map((c: any) => ({
            productId: c.product_id,
            variantId: c.variant_id,
            subVariantId: c.sub_variant_id,
            quantity: Number(c.quantity),
            buyUnit: c.buy_unit,
          })),
          subtotal,
          isCod,
        })
      } catch (err) {
        // Only a store outside India gets here (India answers 0): a parcel its zone can't take is refused, anything else fails.
        if (err instanceof ShippingRefused) return NextResponse.json({ error: refusalText(err.reason), unserviceable: true }, { status: 422 })
        throw err
      }
    }
    // Use the live server quote when it resolved a non-zero transport charge;
    // otherwise fall back to the client-quoted values so the charged total matches
    // what the customer saw instead of silently dropping shipping to 0.
    // Outside India the zone's price is final, 0 included.
    const quoteResolved = quote.shipping > 0 || (!region.isIndia && delivers)
    // Same-day is re-checked now (cut-off, stock, lane) and its price replaces the standard charge.
    const sameDay = await sameDayForOrder(
      parsed.data.deliverySpeed,
      destinationPin,
      cartItems.map((c: any) => ({ productId: c.product_id, variantId: c.variant_id, subVariantId: c.sub_variant_id, quantity: Number(c.quantity) })),
      isCod
    )
    if (sameDay && !sameDay.available) {
      return NextResponse.json({ error: t('errors.order.sameDayUnavailable'), sameDayUnavailable: true }, { status: 409 })
    }
    const appliedShipping = sameDay?.available
      ? sameDay.charge
      : quoteResolved
        ? quote.shipping
        : clientShipping != null
          ? roundStoreMoney(clientShipping, region.currency)
          : 0
    // COD fee only ever applies to COD orders. Prefer the live quote's codFee when the
    // quote resolved; else fall back to the client value (still gated on isCod).
    const appliedCodFee = !isCod ? 0 : quoteResolved ? quote.codFee : clientCodFee != null ? roundStoreMoney(clientCodFee, region.currency) : 0

    const _eddPin = String(destinationPin || '')
    const _eddHandling = Math.max(0, ...cartItems.map((i: any) => Number(i.products?.handling_days ?? 0)))
    const _options = await loadOptionDelivery(cartItems.map((c: any) => ({ variantId: c.variant_id, subVariantId: c.sub_variant_id })))
    const _eddExtra = Math.max(0, ...cartItems.map((i: any, k: number) => lineExtraDays(i.products?.extra_delivery_days, _options[k])))
    const _edd = await resolveCheckoutEdd({
      pin: _eddPin,
      store: await getBusinessValues(),
      handlingDays: _eddHandling,
      extraDays: _eddExtra,
      country: destinationCountry,
    })

    const attribution = attributionFromRequest(request)
    const adsConsent = adsConsentFromRequest(request)
    const lineAddons = await resolveLineAddons(cartItems.map(cartLineAddonInput), isGSTEnabled)
    // Before the transaction: in it, checkouts that each hold a connection would wait on each other for a second one.
    const orderNumber = await entryNumber('order', {
      channel: 'online',
      payment: isCod ? 'cod' : 'prepaid',
      region: regionFact(shippingAddress?.state, region.isIndia),
      customer: user?.user_type === 'business' ? 'business' : 'retail',
      items: cartItems.length,
    }, newOrderNumber)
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
          `SELECT * FROM addresses
           WHERE user_id = $1 AND address_line1 = $2 AND city = $3 AND postal_code = $4${region.isIndia ? '' : ' AND country_code = $5'}
           ORDER BY is_default DESC, created_at DESC`,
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
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             RETURNING *`,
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

      let orderTaxableAmount = 0
      let orderCgst = 0
      let orderSgst = 0
      let orderIgst = 0
      let isIGST = false

      if (isGSTEnabled) {
        const sellerStateCode = (await getBusinessValues()).businessStateCode
        isIGST = isInterStateOrder({ state: shippingAddress?.state, postal_code: destinationPin }, sellerStateCode)
      }

      const itemsWithGST = cartItems.map((item: any) => {
        const unitPrice = lineUnitPrice(item)
        const qty = parseFloat(item.quantity)
        const gstRate = parseFloat(item.products.gst_percentage || '0')
        const itemTotal = money(unitPrice * qty)

        if (isGSTEnabled) {
          const gst = calculateGST(itemTotal, gstRate, isIGST)
          orderTaxableAmount += gst.taxableAmount
          orderCgst += gst.cgst
          orderSgst += gst.sgst
          orderIgst += gst.igst
          return { item, unitPrice, gstRate, itemTotal, gst }
        }

        // GST off ⇒ unitPrice is already ex-GST ⇒ no embedded tax.
        return { item, unitPrice, gstRate, itemTotal, itemTax: 0 }
      })

      orderTaxableAmount = round2(orderTaxableAmount)
      orderCgst = round2(orderCgst)
      orderSgst = round2(orderSgst)
      orderIgst = round2(orderIgst)

      let addrSnapshot: object | null = null
      if (shippingAddressId) {
        const addrRow = await client.query(
          'SELECT full_name, phone, address_line1, address_line2, landmark, city, state, postal_code, country, country_code FROM addresses WHERE id = $1',
          [shippingAddressId]
        )
        addrSnapshot = addrRow.rows[0] || null
      }

      const existingUnpaidResult = await client.query(
        `SELECT o.id, o.order_number FROM orders o
         INNER JOIN payments p ON p.order_id = o.id AND p.payment_gateway = 'razorpay'
         WHERE o.user_id = $1 AND o.payment_status = 'unpaid' AND o.status = 'pending'
         ORDER BY o.created_at DESC LIMIT 1
         FOR UPDATE`,
        [userId]
      )
      if (existingUnpaidResult.rows[0]) {
        const existing = existingUnpaidResult.rows[0]
        throw Object.assign(new Error('EXISTING_UNPAID_ORDER'), {
          existingOrderId: existing.id,
          existingOrderNumber: existing.order_number,
        })
      }

      let appliedDiscount = 0
      if (couponId) {
        const couponResult = await validateCouponForUser({ couponId, userId, subtotal })
        if (couponResult.ok) {
          appliedDiscount = couponResult.appliedDiscount
        }
      }
      const txTotal = money(
        Math.max(0, subtotal - money(appliedDiscount) - money(businessDiscountAmount) + money(appliedShipping) + money(appliedCodFee))
      )

      const orderResult = await client.query(
        `INSERT INTO orders (order_number, user_id, customer_email, customer_phone, customer_name, status, payment_status, payment_mode, subtotal, discount_amount, business_discount_amount, tax_amount, shipping_amount, total_amount, shipping_address_id, billing_address_id, notes, taxable_amount, cgst_amount, sgst_amount, igst_amount, is_igst, shipping_address_snapshot, billing_address_snapshot, estimated_delivery_date, cod_fee_amount, currency)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)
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
          txTotal,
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
      const orderItemIds: string[] = []

      for (const { item, unitPrice, gstRate, itemTotal, gst, itemTax } of itemsWithGST) {
        const tax = isGSTEnabled && gst ? gst.totalTax : itemTax || 0
        const catId = (item as any).products?.category_id
        const bizPct = catId ? (bizDiscountMap[catId] ?? 0) : 0
        const itemBizDiscount = bizPct > 0 ? roundStoreMoney((itemTotal * bizPct) / 100, region.currency) : 0

        // Product-level discount: discount_pct lives on the product and applies to all variants
        const variantDiscPct = Number((item as any).products?.discount_pct ?? 0)
        const mrpUnitPrice = variantDiscPct > 0 ? unitPrice / (1 - variantDiscPct / 100) : unitPrice
        const itemProductDiscount =
          variantDiscPct > 0 ? roundStoreMoney((mrpUnitPrice - unitPrice) * parseFloat(item.quantity), region.currency) : 0

        const totalItemDiscount = roundStoreMoney(itemBizDiscount + itemProductDiscount, region.currency)
        const itemMrp =
          item.sub_variant?.mrp != null
            ? Number(item.sub_variant.mrp)
            : item.variant?.mrp != null
              ? Number(item.variant.mrp)
              : item.products?.mrp != null
                ? Number(item.products.mrp)
                : null
        const snapWeightGrams =
          item.sub_variant?.weight_grams ?? item.variant?.weight_grams ?? item.products?.weight_grams ?? 500
        const snapPackageType =
          item.sub_variant?.package_type ?? item.variant?.package_type ?? item.products?.package_type ?? null
        const snapLengthCm = item.sub_variant?.length_cm ?? item.variant?.length_cm ?? item.products?.length_cm ?? null
        const snapBreadthCm =
          item.sub_variant?.breadth_cm ?? item.variant?.breadth_cm ?? item.products?.breadth_cm ?? null
        const snapHeightCm = item.sub_variant?.height_cm ?? item.variant?.height_cm ?? item.products?.height_cm ?? null
        const inserted = await client.query(
          `INSERT INTO order_items (order_id, product_id, variant_id, sub_variant_id, product_name, product_sku, variant_name, quantity, unit_price, total_price, discount_amount, tax_amount, hsn_code, gst_rate, taxable_amount, cgst_amount, sgst_amount, igst_amount, buy_mode, buy_unit, mrp, weight_grams, package_type, length_cm, breadth_cm, height_cm, is_digital, is_returnable)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28)
           RETURNING id`,
          [
            createdOrder.id,
            item.product_id,
            item.variant?.id || null,
            item.sub_variant?.id || null,
            item.sub_variant
              ? `${item.products.name}${item.variant ? ' - ' + item.variant.variant_name : ''} - ${item.sub_variant.sub_variant_name}`
              : item.variant
                ? `${item.products.name} - ${item.variant.variant_name}`
                : item.products.name,
            item.sub_variant?.sku || item.variant?.sku || item.products.sku,
            item.sub_variant
              ? `${item.variant?.variant_name ? item.variant.variant_name + ' / ' : ''}${item.sub_variant.sub_variant_name}`
              : item.variant?.variant_name || null,
            item.quantity,
            unitPrice,
            itemTotal,
            totalItemDiscount,
            round2(tax),
            isGSTEnabled ? item.products.hsn_code || null : null,
            isGSTEnabled ? gstRate : null,
            isGSTEnabled && gst ? gst.taxableAmount : 0,
            isGSTEnabled && gst ? gst.cgst : 0,
            isGSTEnabled && gst ? gst.sgst : 0,
            isGSTEnabled && gst ? gst.igst : 0,
            item.buy_mode || 'unit',
            item.buy_unit || null,
            itemMrp,
            snapWeightGrams,
            snapPackageType,
            snapLengthCm,
            snapBreadthCm,
            snapHeightCm,
            item.products?.is_digital === true,
            item.products?.is_digital !== true,
          ]
        )
        orderItemIds.push(inserted.rows[0]?.id)
      }

      const added = await insertOrderAddons(client, {
        orderId: createdOrder.id, orderItemIds, lines: lineAddons, gstEnabled: isGSTEnabled, isIgst: isIGST,
      })
      if (added.amount > 0) {
        createdOrder.total_amount = String(roundStoreMoney(Number(createdOrder.total_amount) + added.amount, region.currency))
        createdOrder.addons_amount = String(added.amount)
      }
      const taxed = await taxOrder(client, createdOrder.id)
      if (taxed) Object.assign(createdOrder, taxed, { total_amount: String(taxed.total_amount) })
      await recordBuyerTaxId(client, createdOrder.id, user, region.country)

      await client.query(`DELETE FROM cart_items WHERE user_id = $1 AND COALESCE(saved_for_later, FALSE) = FALSE`, [
        cartUserId,
      ])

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

    const orderItems = cartItems.map((item: any) => {
      const unitPrice = lineUnitPrice(item)
      return {
        order_id: order.id,
        product_id: item.product_id,
        product_name: item.sub_variant
          ? `${item.products.name}${item.variant ? ' - ' + item.variant.variant_name : ''} - ${item.sub_variant.sub_variant_name}`
          : item.variant
            ? `${item.products.name} - ${item.variant.variant_name}`
            : item.products.name,
        product_sku: item.sub_variant?.sku || item.variant?.sku || item.products.sku,
        quantity: item.quantity,
        unit_price: unitPrice,
        total_price: money(unitPrice * parseFloat(item.quantity)),
        buy_mode: item.buy_mode || 'unit',
        buy_unit: item.buy_unit || null,
      }
    })

    await keepPageLocale(userId, request)
    if (isCod || isBank || isManualMethod) {
      // COD and bank transfer start where Site Controls says: pending, or confirmed (then processing when that's the default).
      const placed = await placedOrderStatus()
      await query(`UPDATE orders SET status = $2, updated_at = NOW() WHERE id = $1`, [order.id, placed])
      const confirmedOrder = { ...order, status: placed }
      if (placed === 'confirmed') void afterOrderPlaced(order.id)
      createDraftInvoice(order.id).catch(() => {})
      sendOrderConfirmationEmail(user.email, confirmedOrder, orderItems).catch(() => {})
      sendNewOrderNotification(confirmedOrder, orderItems, user).catch(() => {})
      if (user.notification_channel === 'sms' && user.phone) {
        sendOrderConfirmedSMS({
          phone: user.phone,
          orderNumber: order.order_number,
          total: Number(order.total_amount),
        }).catch(() => {})
      }
    }

    logActivity({
      userId,
      kind: 'order_placed',
      referenceId: order.id,
      referenceType: 'orders',
      summary: `Placed order #${order.order_number} — ${formatMoney(Number(order.total_amount), { currency: region.currency, ...(region.isIndia ? { fractionDigits: 0 } : {}) })}`,
      metadata: { orderNumber: order.order_number, total: order.total_amount, itemCount: orderItems.length },
    }).catch(() => {})

    recordImplicitSignalsForProducts(
      userId,
      orderItems.map(i => i.product_id),
      'purchased'
    ).catch(() => {})

    if (Number(order.total_amount) >= 50000) {
      createAutoTask({
        userId,
        sourceKind: 'review_high_value_order',
        sourceRefId: order.id,
        title: `Review high-value order #${order.order_number} (${plainPrice(Number(order.total_amount), region.currency)})`,
        description: 'Large order — verify stock, address, and payment before fulfilling.',
        priority: 'high',
        dueInDays: 0,
      }).catch(() => {})
    }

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
  } catch (err: any) {
    if (err?.message === 'EXISTING_UNPAID_ORDER') {
      return NextResponse.json(
        {
          error: t('errors.order.unpaid'),
          existingOrderId: err.existingOrderId,
          existingOrderNumber: err.existingOrderNumber,
        },
        { status: 409 }
      )
    }
    return NextResponse.json({ error: t('errors.checkout.serverError') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)

import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { cartOwner, existingCartOwner } from '@/lib/shared/guest-user'
import { recordImplicitSignal } from '@/lib/shared/ai-feedback'
import { logActivity } from '@/lib/shared/activity'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { boughtUnit } from '@/lib/catalog/bought-unit'
import { buyableQuantity, validatePurchaseQuantity } from '@/lib/catalog/selling-unit'
import { unitCapError } from '@/lib/catalog/cart-unit-cap'
import { moqError } from '@/lib/catalog/moq'
import { cartFullFor } from '@/lib/orders/cart-limit'
import { ADD_TO_LINE, CART_LINE_KEY, namesNoUnit, savePackLines, withCurrentPrices } from '@/lib/orders/cart-prices'
import { ownUnitPrice } from '@/lib/catalog/pricing'
import { optionMissingSql } from '@/lib/orders/cart-options'
import { chooseOptions, shopperMessage } from '@storefront/lib/shopper-messages'
import { localizeLineItems } from '@/lib/i18n/content/entities/catalog-read'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { offeredAddonIds, withCartAddons } from '@/lib/catalog/product-addons'
import { getPriorPrices } from '@/lib/catalog/prior-price'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'
import { sellingUnitPrice, unitScopeSql } from '@jeffi/api-contracts/src/selling-units'
import { calendarDay, zonedToday } from '@jeffi/i18n'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { roundStoreMoney } from '@/lib/orders/store-money'

const AddCartSchema = z
  .object({
    productId: zUuid.optional(),
    variantId: zUuid.nullish(),
    subVariantId: zUuid.nullish(),
    quantity: z.number().positive().optional(),
    buyMode: z.string().max(40).nullish(),
    buyUnit: z.string().nullish(),
    addonIds: z.array(zUuid).max(40).nullish(),
  })
  .refine(d => d.productId !== undefined || d.variantId !== undefined, {
    message: 'productId or variantId is required',
  })

const UpdateCartSchema = z.object({
  cartItemId: zUuid,
  quantity: z.number().min(0).optional(),
  savedForLater: z.boolean().optional(),
  addonIds: z.array(zUuid).max(40).optional(),
})

async function resolveUser(request: NextRequest) {
  const authResult = await authenticateUser(request)
  const authUserId = authResult?.userId
  // Same rule as checkout's business pricing: a business session or the business portal.
  const isBusiness = authResult?.isBusiness === true || (!!authUserId && request.headers.get('x-auth-portal') === 'business')
  return { authUserId, isBusiness }
}

async function activeLineQuantity(
  userId: string,
  productId: string,
  variantId: string | null | undefined,
  subVariantId: string | null | undefined,
  buyMode: string
): Promise<number> {
  const row = await queryOne<{ quantity: string | number }>(
    `SELECT quantity FROM cart_items
      WHERE user_id = $1 AND product_id = $2
        AND variant_id IS NOT DISTINCT FROM $3 AND sub_variant_id IS NOT DISTINCT FROM $4
        AND buy_mode = $5 AND COALESCE(saved_for_later, FALSE) = FALSE`,
    [userId, productId, variantId || null, subVariantId || null, buyMode]
  )
  return row ? Number(row.quantity) || 0 : 0
}

const cartFull = (error: string) => NextResponse.json({ error, code: 'CART_PRODUCT_LIMIT' }, { status: 409 })

async function handleGet(request: NextRequest) {
  try {
    const who = await resolveUser(request)
    const userId = await existingCartOwner(who.authUserId)
    if (!userId) return NextResponse.json({ items: [] })
    const url = new URL(request.url)
    const savedOnly = url.searchParams.get('saved') === '1'
    const savedFilter = savedOnly ? 'TRUE' : 'FALSE'

    // Digital products are Buy Now only; purge legacy cart/saved lines so checkout never sees them.
    await query(
      `DELETE FROM cart_items ci USING products p
        WHERE ci.product_id = p.id AND ci.user_id = $1 AND p.is_digital = TRUE`,
      [userId]
    )

    const cartItems = await queryMany(
      `
      SELECT
        ci.*,
        json_build_object(
          'id', p.id, 'name', p.name, 'slug', p.slug, 'sku', p.sku,
          'base_price', p.base_price, 'price_ex_gst', p.price_ex_gst, 'mrp', p.mrp,
          'gst_percentage', p.gst_percentage,
          'stock_status', p.stock_status,
          'is_active', p.is_active,
          'is_cod_allowed', p.is_cod_allowed,
          'fragile', p.fragile,
          'hazardous', p.hazardous,
          'flammable', p.flammable,
          'is_digital', COALESCE(p.is_digital, FALSE),
          'handling_days', p.handling_days,
          'extra_delivery_days', p.extra_delivery_days,
          'brand_name', b.name, 'category_id', p.category_id,
          'product_images', COALESCE(
            (SELECT json_agg(json_build_object('thumbnail_url', pi.thumbnail_url, 'image_url', pi.image_url, 'is_primary', pi.is_primary))
             FROM product_images pi WHERE pi.product_id = p.id),
            '[]'::json
          )
        ) AS products,
        CASE WHEN ci.variant_id IS NOT NULL THEN
          json_build_object(
            'id', pv.id, 'variant_name', pv.variant_name, 'sku', pv.sku,
            'price', pv.price, 'mrp', pv.mrp, 'price_ex_gst', pv.price_ex_gst,
            'stock_status', pv.stock_status,
            'pricing_type', pv.pricing_type, 'unit', pv.unit, 'numeric_value', pv.numeric_value
          )
        ELSE NULL END AS variant,
        CASE WHEN ci.sub_variant_id IS NOT NULL THEN
          json_build_object(
            'id', psv.id, 'sub_variant_name', psv.sub_variant_name, 'sku', psv.sku,
            'price', psv.price, 'mrp', psv.mrp, 'price_ex_gst', psv.price_ex_gst,
            'mrp_ex_gst', psv.mrp_ex_gst,
            'stock_status', psv.stock_status, 'inventory_quantity', psv.inventory_quantity
          )
        ELSE NULL END AS sub_variant,
        COALESCE(
          (SELECT json_build_object(
             'unit', pu.unit,
             'display_label', pu.display_label,
             'factor', pu.factor,
             'is_base', pu.is_base,
             'dimension', pu.dimension,
             'min_qty', pu.min_qty,
             'max_qty', pu.max_qty,
             'qty_step', pu.qty_step
           )
           FROM product_units pu
           WHERE ${unitScopeSql('pu', 'ci.product_id', 'ci.variant_id', 'ci.sub_variant_id')}
             AND pu.unit = ci.buy_unit
           LIMIT 1
          ),
          NULL
        ) AS cart_item_unit,
        -- What one of the unit bought holds (buy_mode, in the set in force): GST-off lines are priced with it.
        (SELECT pu.factor FROM product_units pu
          WHERE ${unitScopeSql('pu', 'ci.product_id', 'ci.variant_id', 'ci.sub_variant_id')}
            AND pu.unit = ci.buy_mode AND ci.buy_mode <> 'unit'
          LIMIT 1) AS unit_factor,
        COALESCE(p.is_digital, FALSE) AS is_digital
      FROM cart_items ci
      LEFT JOIN products p ON ci.product_id = p.id
      LEFT JOIN brands b ON p.brand_id = b.id
      LEFT JOIN product_variants pv ON ci.variant_id = pv.id
      LEFT JOIN product_sub_variants psv ON ci.sub_variant_id = psv.id
      WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = ${savedFilter}
        AND COALESCE(p.is_digital, FALSE) = FALSE
    `,
      [userId]
    )

    const { gstEnabled } = await getFeatureFlags()
    const lines = await withCartAddons(await withCurrentPrices(userId, cartItems || [], gstEnabled), gstEnabled)
    // Rule 4(13): each line's prior price, per base unit on both GST bases; the line works out what it shows. Trade buyers see none.
    const priors = who.isBusiness ? [] : await getPriorPrices(lines.map(l => ({ productId: l.product_id, variantId: l.variant_id, subVariantId: l.sub_variant_id })))
    const priced = who.isBusiness ? lines : lines.map((l, i) => ({ ...l, prior_price: priors[i] ?? null }))
    // The variant / sub-variant's extra delivery days and once-per-line charge, for the cart and checkout notes.
    const options = await loadOptionDelivery(priced.map((l: any) => ({ variantId: l.variant_id, subVariantId: l.sub_variant_id })))
    const withOptions = priced.map((l, i) => ({ ...l, option_extra_days: options[i].extraDays, option_extra_charge: options[i].extraCharge }))
    return NextResponse.json({ items: await localizeLineItems(withOptions, new URL(request.url).searchParams.get('locale')) })
  } catch (err) {
    console.error('[cart] GET failed:', err)
    const t = await getTranslations('checkout')
    return NextResponse.json({ error: t('errors.cart.fetchFailed') }, { status: 500 })
  }
}

async function post(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const body = await request.json()
    const parsedCart = parseBody(AddCartSchema, body)
    if (!parsedCart.ok) return parsedCart.response
    const { productId, subVariantId } = parsedCart.data
    let variantId = parsedCart.data.variantId
    let quantity = parsedCart.data.quantity ?? 1

    const { authUserId, isBusiness } = await resolveUser(request)
    const userId = await cartOwner(authUserId)

    const product = await queryOne(
      `SELECT p.id, p.name, p.base_price, p.price_ex_gst, p.gst_percentage, p.is_active, p.launch_date, p.discontinue_date, p.stock_status, p.is_digital, p.moq,
              ${optionMissingSql('$2::uuid', '$3::uuid')} AS option_missing
         FROM products p WHERE p.id = $1`,
      [productId, variantId || null, subVariantId || null]
    )
    if (!productId || !product) return NextResponse.json({ error: t('errors.cart.productNotFound') }, { status: 404 })
    if (!product.is_active) return NextResponse.json({ error: t('errors.cart.unavailable') }, { status: 410 })
    // Launch and discontinue dates are calendar days, read against the store's own today.
    const region = await getStoreRegion()
    const today = zonedToday(region.timeZone)
    if (product.launch_date && calendarDay(product.launch_date) > today) {
      return NextResponse.json({ error: t('errors.cart.notYetAvailable') }, { status: 410 })
    }
    if (product.discontinue_date && calendarDay(product.discontinue_date) <= today) {
      return NextResponse.json({ error: t('errors.cart.discontinued') }, { status: 410 })
    }
    // Digital titles skip the cart entirely; Buy Now grants access at payment.
    if (product.is_digital === true) {
      return NextResponse.json(
        { error: t('errors.cart.digitalBuyNow'), code: 'DIGITAL_BUY_NOW_ONLY' },
        { status: 409 }
      )
    }

    // Its page sells an option, at the option's price and from its stock, never the product around them.
    if (product.option_missing) return NextResponse.json({ error: await chooseOptions() }, { status: 400 })

    let priceAtAddition: number

    if (subVariantId) {
      const subVariant = await queryOne(
        'SELECT id, variant_id::text, price, stock_status FROM product_sub_variants WHERE id = $1 AND product_id = $2 AND is_active = true',
        [subVariantId, productId]
      )
      if (!subVariant || (variantId && variantId !== subVariant.variant_id)) return NextResponse.json({ error: t('errors.cart.subVariantNotFound') }, { status: 404 })
      if (subVariant.stock_status === 'Out of Stock')
        return NextResponse.json({ error: t('errors.cart.outOfStock') }, { status: 409 })
      variantId = subVariant.variant_id as string
      const variant = await queryOne(
        'SELECT id, price FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = true',
        [variantId, productId]
      )
      if (!variant) return NextResponse.json({ error: t('errors.cart.variantNotFound') }, { status: 404 })
      priceAtAddition = subVariant.price ?? variant.price ?? product.base_price
    } else if (variantId) {
      const variant = await queryOne(
        'SELECT id, price, price_ex_gst, stock_status FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = true',
        [variantId, productId]
      )
      if (!variant) return NextResponse.json({ error: t('errors.cart.variantNotFound') }, { status: 404 })
      if (variant.stock_status === 'Out of Stock')
        return NextResponse.json({ error: t('errors.cart.outOfStock') }, { status: 409 })
      priceAtAddition = variant.price ?? product.base_price
    } else {
      if (product.stock_status === 'Out of Stock')
        return NextResponse.json({ error: t('errors.cart.outOfStock') }, { status: 409 })
      priceAtAddition = ownUnitPrice(product, (await getFeatureFlags()).gstEnabled)
    }

    // The unit bought, with its factor in the price saved and its min / max / step held to here, not only on the page.
    const { buyMode, buyUnit, unit: sellingUnit, chosen } = await boughtUnit({
      productId,
      variantId,
      subVariantId,
      buyMode: parsedCart.data.buyMode,
      buyUnit: parsedCart.data.buyUnit,
    })
    if (sellingUnit) {
      priceAtAddition = roundStoreMoney(sellingUnitPrice(priceAtAddition, sellingUnit.factor), region.currency)
      await savePackLines(userId)
    }
    // Adds merge into the existing line, so max_qty caps in-cart + adding (rejected, never clamped).
    const existingQty = sellingUnit ? await activeLineQuantity(userId, productId, variantId, subVariantId, buyMode) : 0
    // Whoever named no unit didn't see its least quantity either.
    if (sellingUnit && chosen) quantity = buyableQuantity(quantity, sellingUnit, existingQty)
    if (sellingUnit) {
      const capErr = unitCapError(sellingUnit.max_qty, existingQty, Number(quantity))
      if (capErr) {
        return NextResponse.json({ error: shopperMessage(capErr, t), code: 'UNIT_MAX_EXCEEDED' }, { status: 400 })
      }
    }
    const qtyCheck = validatePurchaseQuantity(Number(quantity) + existingQty, sellingUnit)
    if (!qtyCheck.ok) {
      return NextResponse.json({ error: shopperMessage(qtyCheck.reason!, t) }, { status: 400 })
    }
    if (isBusiness && Number(product.moq) > 1) {
      const inLine = sellingUnit ? existingQty : await activeLineQuantity(userId, productId, variantId, subVariantId, buyMode)
      const err = moqError(product.moq, Number(quantity) + inLine, sellingUnit)
      if (err) return NextResponse.json({ error: shopperMessage(err, t), code: 'BELOW_MOQ' }, { status: 400 })
    }

    const full = await cartFullFor(userId, { product_id: productId, variant_id: variantId, sub_variant_id: subVariantId })
    if (full) return cartFull(t('errors.cart.productLimit', { max: full }))
    const addonIds = await offeredAddonIds(productId, variantId || null, subVariantId || null, parsedCart.data.addonIds ?? [])

    // Adding again merges the picked services / warranty into the line.
    const upsertResult = await query(
      `INSERT INTO cart_items (user_id, product_id, variant_id, sub_variant_id, quantity, price_at_addition, buy_mode, buy_unit, addon_ids)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::uuid[])
       ON CONFLICT (${CART_LINE_KEY}) DO UPDATE SET ${ADD_TO_LINE}
       RETURNING quantity, (xmax = 0) AS inserted`,
      [userId, productId, variantId || null, subVariantId || null, quantity, priceAtAddition, buyMode, buyUnit || null, addonIds]
    )
    const newQuantity = upsertResult.rows[0]?.quantity
    const wasInserted = upsertResult.rows[0]?.inserted

    recordImplicitSignal(userId, productId, 'added_to_cart').catch(() => {})
    const authResult2 = await authenticateUser(request)
    const realUserId2 = authResult2?.userId
    if (realUserId2) {
      logActivity({
        userId: realUserId2,
        kind: 'cart_item_added',
        referenceId: productId,
        referenceType: 'products',
        summary: `Added "${product.name}" to cart${quantity > 1 ? ` (×${quantity})` : ''}`,
        metadata: { productId, quantity, variantId: variantId || null, buyMode },
      }).catch(() => {})
    }

    return NextResponse.json({
      message: wasInserted ? t('errors.cart.added') : t('errors.cart.updated'),
      quantity: newQuantity,
      // What went in: more than was asked for when the server took the pack.
      added: quantity,
      unit: sellingUnit && { unit: sellingUnit.unit, display_label: sellingUnit.display_label, dimension: sellingUnit.dimension },
    })
  } catch (err) {
    console.error('[cart] POST failed:', err)
    return NextResponse.json({ error: t('errors.cart.addFailed') }, { status: 500 })
  }
}

async function patch(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const body = await request.json()
    const parsedUpdate = parseBody(UpdateCartSchema, body)
    if (!parsedUpdate.ok) return parsedUpdate.response
    const { cartItemId, quantity, savedForLater, addonIds } = parsedUpdate.data

    const { authUserId, isBusiness } = await resolveUser(request)
    const userId = await existingCartOwner(authUserId)
    if (!userId) return NextResponse.json({ error: t('errors.cart.itemNotFound') }, { status: 404 })

    const cartItem = await queryOne(
      `
      SELECT ci.*, COALESCE(p.is_digital, FALSE) AS is_digital, p.moq
      FROM cart_items ci
      LEFT JOIN products p ON p.id = ci.product_id
      WHERE ci.id = $1 AND ci.user_id = $2
    `,
      [cartItemId, userId]
    )

    if (!cartItem) return NextResponse.json({ error: t('errors.cart.itemNotFound') }, { status: 404 })

    if (cartItem.is_digital === true) {
      await query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2', [cartItemId, userId])
      return NextResponse.json(
        { error: t('errors.cart.digitalBuyNow'), code: 'DIGITAL_BUY_NOW_ONLY' },
        { status: 409 }
      )
    }

    if (addonIds) {
      const kept = await offeredAddonIds(cartItem.product_id, cartItem.variant_id, cartItem.sub_variant_id, addonIds)
      await query('UPDATE cart_items SET addon_ids = $1::uuid[], updated_at = NOW() WHERE id = $2 AND user_id = $3', [kept, cartItemId, userId])
      if (typeof savedForLater !== 'boolean' && typeof quantity !== 'number') return NextResponse.json({ addonIds: kept })
    }

    if (typeof savedForLater === 'boolean') {
      const full = savedForLater ? null : await cartFullFor(userId, cartItem)
      if (full) return cartFull(t('errors.cart.productLimit', { max: full }))
      await query(
        'UPDATE cart_items SET saved_for_later = $1, saved_at = CASE WHEN $1 THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = $2',
        [savedForLater, cartItemId]
      )
      return NextResponse.json({ message: savedForLater ? t('errors.cart.savedForLater') : t('errors.cart.movedToCart') })
    }

    if (typeof quantity === 'number') {
      const { unit } =
        quantity > 0
          ? await boughtUnit({
              productId: cartItem.product_id,
              variantId: cartItem.variant_id,
              subVariantId: cartItem.sub_variant_id,
              buyMode: cartItem.buy_mode,
              buyUnit: cartItem.buy_unit,
            })
          : { unit: null }
      // A line of pieces from before is shown in packs: the number counts those, and the pack is saved with it.
      const pack = unit && namesNoUnit(cartItem) ? unit : null
      const beside =
        pack && !cartItem.saved_for_later
          ? await activeLineQuantity(userId, cartItem.product_id, cartItem.variant_id, cartItem.sub_variant_id, pack.unit)
          : 0
      if (unit?.max_qty != null && quantity + beside > unit.max_qty) {
        return NextResponse.json(
          { error: t('errors.cart.maxQty', { max: String(unit.max_qty), unit: unit.unit }), code: 'UNIT_MAX_EXCEEDED' },
          { status: 400 }
        )
      }
      // Removing the line (quantity 0) is always allowed.
      const moqErr = isBusiness ? moqError(cartItem.moq, quantity + beside, unit) : null
      if (moqErr) return NextResponse.json({ error: shopperMessage(moqErr, t), code: 'BELOW_MOQ' }, { status: 400 })
      if (pack && !cartItem.saved_for_later) await savePackLines(userId, { id: cartItemId, quantity })
      else await query('UPDATE cart_items SET quantity = $1, updated_at = NOW() WHERE id = $2', [quantity * (pack?.factor ?? 1), cartItemId])
      return NextResponse.json({ message: t('errors.cart.updated') })
    }

    return NextResponse.json({ error: t('errors.cart.noFields') }, { status: 400 })
  } catch (err) {
    console.error('[cart] PATCH failed:', err)
    return NextResponse.json({ error: t('errors.cart.updateFailed') }, { status: 500 })
  }
}

async function handleDelete(request: NextRequest) {
  const t = await getTranslations('checkout')
  try {
    const { searchParams } = new URL(request.url)
    const cartItemId = searchParams.get('id')

    const { authUserId } = await resolveUser(request)
    const userId = await existingCartOwner(authUserId)
    if (!userId) return NextResponse.json({ message: t('errors.cart.removed') })

    const cartItem = await queryOne<{ product_id: string; product_name: string }>(
      `SELECT ci.product_id::text, p.name AS product_name
         FROM cart_items ci JOIN products p ON p.id = ci.product_id
        WHERE ci.id = $1 AND ci.user_id = $2`,
      [cartItemId, userId]
    )

    await query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2', [cartItemId, userId])

    if (cartItem && authUserId) {
      logActivity({
        userId: authUserId,
        kind: 'cart_item_removed',
        referenceId: cartItem.product_id,
        referenceType: 'products',
        summary: `Removed "${cartItem.product_name}" from cart`,
      }).catch(() => {})
    }

    return NextResponse.json({ message: t('errors.cart.removed') })
  } catch (err) {
    console.error('[cart] DELETE failed:', err)
    return NextResponse.json({ error: t('errors.cart.removeFailed') }, { status: 500 })
  }
}

export const GET = withApiErrors(handleGet)
export const POST = withApiErrors(post)
export const PATCH = withApiErrors(patch)
export const DELETE = withApiErrors(handleDelete)

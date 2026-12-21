import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { cartOwner, existingCartOwner } from '@/lib/shared/guest-user'
import { recordImplicitSignal } from '@/lib/shared/ai-feedback'
import { logActivity } from '@/lib/shared/activity'
import { parseBody, zUuid } from '@/lib/shared/validate'
import { toSellingUnit, validatePurchaseQuantity } from '@/lib/catalog/selling-unit'
import { unitCapError } from '@/lib/catalog/cart-unit-cap'
import { moqError } from '@/lib/catalog/moq'
import { cartFullFor } from '@/lib/orders/cart-limit'
import { withCurrentPrices } from '@/lib/orders/cart-prices'
import { ownUnitPrice } from '@/lib/catalog/pricing'
import { shopperMessage } from '@storefront/lib/shopper-messages'
import { localizeLineItems } from '@/lib/i18n/content/entities/catalog-read'
import { withApiErrors } from '@storefront/lib/api-messages'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { offeredAddonIds, withCartAddons } from '@/lib/catalog/product-addons'
import { getPriorPrices } from '@/lib/catalog/prior-price'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'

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

async function lineUnitConstraint(
  productId: string,
  buyUnit: string,
  variantId: string | null,
  subVariantId: string | null
) {
  return queryOne<{
    unit: string
    factor: string
    dimension: string
    qty_step: string
    min_qty: string
    max_qty: string | null
  }>(
    `SELECT unit, factor::text, dimension, qty_step::text, min_qty::text, max_qty::text
       FROM product_units
      WHERE product_id = $1 AND unit = $2
        AND ( ($4::uuid IS NOT NULL AND sub_variant_id = $4::uuid)
              OR (sub_variant_id IS NULL AND variant_id = $3)
              OR (sub_variant_id IS NULL AND variant_id IS NULL) )
      ORDER BY sub_variant_id NULLS LAST, variant_id NULLS LAST
      LIMIT 1`,
    [productId, buyUnit, variantId, subVariantId]
  )
}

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
           WHERE pu.product_id = ci.product_id
             AND pu.unit = ci.buy_unit
             AND (
               (ci.sub_variant_id IS NOT NULL AND pu.sub_variant_id = ci.sub_variant_id)
               OR (pu.sub_variant_id IS NULL AND pu.variant_id = ci.variant_id AND NOT EXISTS (
                 SELECT 1 FROM product_units pu2
                 WHERE pu2.product_id = ci.product_id
                   AND pu2.unit = ci.buy_unit
                   AND pu2.sub_variant_id = ci.sub_variant_id
               ))
               OR (pu.sub_variant_id IS NULL AND pu.variant_id IS NULL AND NOT EXISTS (
                 SELECT 1 FROM product_units pu2
                 WHERE pu2.product_id = ci.product_id
                   AND pu2.unit = ci.buy_unit
                   AND (pu2.sub_variant_id = ci.sub_variant_id OR pu2.variant_id = ci.variant_id)
               ))
             )
           ORDER BY pu.sub_variant_id NULLS LAST, pu.variant_id NULLS LAST
           LIMIT 1
          ),
          NULL
        ) AS cart_item_unit,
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
    const { productId, variantId, subVariantId } = parsedCart.data
    const buyMode = parsedCart.data.buyMode || 'unit'
    const buyUnit = parsedCart.data.buyUnit
    const quantity = parsedCart.data.quantity ?? 1

    const { authUserId, isBusiness } = await resolveUser(request)
    const userId = await cartOwner(authUserId)

    const product = await queryOne(
      'SELECT id, name, base_price, price_ex_gst, gst_percentage, is_active, launch_date, discontinue_date, stock_status, is_digital, moq FROM products WHERE id = $1',
      [productId]
    )
    if (!productId || !product) return NextResponse.json({ error: t('errors.cart.productNotFound') }, { status: 404 })
    if (!product.is_active) return NextResponse.json({ error: t('errors.cart.unavailable') }, { status: 410 })
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    if (product.launch_date && new Date(product.launch_date) > today) {
      return NextResponse.json({ error: t('errors.cart.notYetAvailable') }, { status: 410 })
    }
    if (product.discontinue_date && new Date(product.discontinue_date) <= today) {
      return NextResponse.json({ error: t('errors.cart.discontinued') }, { status: 410 })
    }
    // Digital titles skip the cart entirely; Buy Now grants access at payment.
    if (product.is_digital === true) {
      return NextResponse.json(
        { error: t('errors.cart.digitalBuyNow'), code: 'DIGITAL_BUY_NOW_ONLY' },
        { status: 409 }
      )
    }

    let priceAtAddition: number

    if (subVariantId) {
      const subVariant = await queryOne(
        'SELECT id, price, stock_status FROM product_sub_variants WHERE id = $1 AND is_active = true',
        [subVariantId]
      )
      if (!subVariant) return NextResponse.json({ error: t('errors.cart.subVariantNotFound') }, { status: 404 })
      if (subVariant.stock_status === 'Out of Stock')
        return NextResponse.json({ error: t('errors.cart.outOfStock') }, { status: 409 })
      if (variantId) {
        const variant = await queryOne(
          'SELECT id, price FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = true',
          [variantId, productId]
        )
        if (!variant) return NextResponse.json({ error: t('errors.cart.variantNotFound') }, { status: 404 })
        priceAtAddition = subVariant.price ?? variant.price ?? product.base_price
      } else {
        priceAtAddition = subVariant.price ?? product.base_price
      }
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

    // Apply unit factor: if buying by a non-base unit (e.g. 'm' when base is 'pc'),
    // multiply price by the unit's factor so the stored price is per-selected-unit.
    if (buyMode && buyMode !== 'unit') {
      const effectiveVariantId = variantId || null
      const effectiveSubVariantId = subVariantId || null
      // Prefer sub-variant-level unit, then variant-level, then product-level
      const unitRow = await queryOne<{ factor: string | number; is_base: boolean }>(
        `SELECT factor, is_base FROM product_units
         WHERE product_id = $1 AND unit = $2
           AND (
             ($4::uuid IS NOT NULL AND sub_variant_id = $4::uuid)
             OR (sub_variant_id IS NULL AND variant_id = $3 AND NOT EXISTS (
               SELECT 1 FROM product_units pu2 WHERE pu2.product_id = $1 AND pu2.unit = $2 AND pu2.sub_variant_id = $4::uuid
             ))
             OR (sub_variant_id IS NULL AND variant_id IS NULL AND NOT EXISTS (
               SELECT 1 FROM product_units pu2 WHERE pu2.product_id = $1 AND pu2.unit = $2
                 AND (pu2.sub_variant_id = $4::uuid OR pu2.variant_id = $3)
             ))
           )
         ORDER BY sub_variant_id NULLS LAST, variant_id NULLS LAST
         LIMIT 1`,
        [productId, buyMode, effectiveVariantId, effectiveSubVariantId]
      )
      if (unitRow) {
        priceAtAddition = round2(priceAtAddition * Number(unitRow.factor))
      }
    }

    // Enforce the selling unit's min/max/qty_step server-side (previously UI-only).
    // Resolve the unit constraints for the chosen buyUnit; validate the quantity.
    const constraintRow = buyUnit
      ? await lineUnitConstraint(productId, buyUnit, variantId || null, subVariantId || null)
      : null
    // Adds merge into the existing line, so max_qty caps in-cart + adding (rejected, never clamped).
    const sellingUnit = toSellingUnit(constraintRow)
    const existingQty = sellingUnit ? await activeLineQuantity(userId, productId, variantId, subVariantId, buyMode) : 0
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
       ON CONFLICT (
         user_id,
         product_id,
         COALESCE(variant_id,     '00000000-0000-0000-0000-000000000000'::uuid),
         COALESCE(sub_variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
         buy_mode
       )
       DO UPDATE SET
         quantity = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.quantity ELSE cart_items.quantity + EXCLUDED.quantity END,
         price_at_addition = CASE WHEN cart_items.saved_for_later OR (cart_items.variant_id IS NULL AND cart_items.sub_variant_id IS NULL)
                                  THEN EXCLUDED.price_at_addition ELSE cart_items.price_at_addition END,
         buy_unit = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.buy_unit ELSE cart_items.buy_unit END,
         addon_ids = CASE WHEN cart_items.saved_for_later THEN EXCLUDED.addon_ids
                          ELSE ARRAY(SELECT DISTINCT unnest(cart_items.addon_ids || EXCLUDED.addon_ids)) END,
         saved_for_later = FALSE,
         saved_at = NULL,
         updated_at = NOW()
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
      const unit =
        quantity > 0 && cartItem.buy_unit
          ? toSellingUnit(await lineUnitConstraint(cartItem.product_id, cartItem.buy_unit, cartItem.variant_id, cartItem.sub_variant_id))
          : null
      if (unit?.max_qty != null && quantity > unit.max_qty) {
        return NextResponse.json(
          { error: t('errors.cart.maxQty', { max: String(unit.max_qty), unit: unit.unit }), code: 'UNIT_MAX_EXCEEDED' },
          { status: 400 }
        )
      }
      // Removing the line (quantity 0) is always allowed.
      const moqErr = isBusiness ? moqError(cartItem.moq, quantity, unit) : null
      if (moqErr) return NextResponse.json({ error: shopperMessage(moqErr, t), code: 'BELOW_MOQ' }, { status: 400 })
      await query('UPDATE cart_items SET quantity = $1, updated_at = NOW() WHERE id = $2', [quantity, cartItemId])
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

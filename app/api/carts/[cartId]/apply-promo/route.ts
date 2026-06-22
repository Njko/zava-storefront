import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getPromoCode, isPromoCodeValid, calculateDiscount, applyPromoRequestSchema, applyPromoResponseSchema } from '@/lib/promo';
import { getAuthUser } from '@/lib/auth';

/**
 * Applies a promo code to a cart and returns the updated cart with discount breakdown.
 *
 * Requires authentication (Bearer token) and authorization (user owns the cart).
 *
 * POST /api/carts/:cartId/apply-promo
 *
 * Request headers:
 * ```
 * Authorization: Bearer user_123
 * ```
 *
 * Request body:
 * ```json
 * { "promoCode": "SAVE10" }
 * ```
 *
 * Response on success (200):
 * ```json
 * {
 *   "cartId": "cart_123",
 *   "promoCode": "SAVE10",
 *   "discountPercentage": 10,
 *   "discountAmount": 1000,
 *   "originalTotal": 10000,
 *   "newTotal": 9000,
 *   "validFrom": "2026-01-01T00:00:00Z",
 *   "validUntil": "2026-12-31T23:59:59Z"
 * }
 * ```
 *
 * Error responses:
 * - 401 if not authenticated
 * - 403 if user does not own the cart
 * - 400 if promo code is invalid, expired, or malformed
 * - 404 if cart not found (generic message)
 * - 409 if cart was modified by concurrent request (race condition)
 *
 * @param req - The Next.js request object
 * @param context - Route context containing cartId
 * @returns JSON response with discount information or error
 *
 * @example
 * const res = await fetch('/api/carts/cart_123/apply-promo', {
 *   method: 'POST',
 *   headers: { 'Authorization': 'Bearer user_123' },
 *   body: JSON.stringify({ promoCode: 'SAVE10' }),
 * });
 * const data = await res.json();
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { cartId: string } }
) {
  try {
    // 1. Authentication check (fail closed)
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json(
        {
          error: 'unauthorized',
          message: 'Authentication required',
        },
        { status: 401 }
      );
    }

    // Validate and parse request body
    const body = await req.json();
    const parsed = applyPromoRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'invalid_request',
          message: 'Promo code must be a non-empty string',
        },
        { status: 400 }
      );
    }

    const { promoCode } = parsed.data;
    const { cartId } = params;

    // Validate cart exists (generic error message)
    const cart = await db.getCart(cartId);
    if (!cart) {
      return NextResponse.json(
        {
          error: 'not_found',
          message: 'The requested resource was not found',
        },
        { status: 404 }
      );
    }

    // 2. Authorization check (IDOR prevention) - verify user owns the cart
    if (cart.userId !== authUser.userId) {
      return NextResponse.json(
        {
          error: 'forbidden',
          message: 'Access denied',
        },
        { status: 403 }
      );
    }

    // Fetch promo code from database
    const promoDB = await getPromoCode(db, promoCode);
    if (!promoDB) {
      // Generic error message (no promo code disclosure)
      return NextResponse.json(
        {
          error: 'invalid_promo_code',
          message: 'The promo code is invalid or has expired',
        },
        { status: 400 }
      );
    }

    // Validate promo code is active and within date range
    if (!isPromoCodeValid(promoDB)) {
      // Generic error message (no promo code disclosure)
      return NextResponse.json(
        {
          error: 'invalid_promo_code',
          message: 'The promo code is invalid or has expired',
        },
        { status: 400 }
      );
    }

    // Calculate discount
    const discountAmount = calculateDiscount(cart.subtotalCents, promoDB.discountPercentage);
    const newTotal = Math.max(0, cart.subtotalCents - discountAmount);

    // Update cart with promo code and discount
    // Pass the current updatedAt for optimistic locking (race condition prevention)
    const updateSuccess = await db.updateCartWithPromo(
      cartId,
      promoDB.code,
      discountAmount,
      newTotal,
      cart.updatedAt
    );

    // Fail closed: if update failed, cart was concurrently modified
    if (!updateSuccess) {
      return NextResponse.json(
        {
          error: 'conflict',
          message: 'The cart was modified. Please retry your request',
        },
        { status: 409 }
      );
    }

    // Return response
    const response = applyPromoResponseSchema.parse({
      cartId,
      promoCode: promoDB.code,
      discountPercentage: promoDB.discountPercentage,
      discountAmount,
      originalTotal: cart.subtotalCents,
      newTotal,
      validFrom: promoDB.validFrom,
      validUntil: promoDB.validUntil,
    });

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json(
        {
          error: 'invalid_json',
          message: 'Request body must be valid JSON',
        },
        { status: 400 }
      );
    }

    // Log detailed error for debugging (never expose in response)
    console.error('Error applying promo code:', error);

    return NextResponse.json(
      {
        error: 'internal_error',
        message: 'An internal error occurred while applying the promo code',
      },
      { status: 500 }
    );
  }
}

import { NextRequest } from 'next/server';

/**
 * Represents an authenticated user.
 *
 * @example
 * const user: AuthUser = { userId: 'user_123' };
 */
export type AuthUser = {
  userId: string;
};

/**
 * Extracts and validates authentication from the request.
 *
 * This is a stub implementation for demo purposes. In production, this would:
 * - Verify JWT tokens
 * - Validate session cookies
 * - Check against an identity provider
 *
 * @param req - The Next.js request object
 * @returns AuthUser if authenticated, null otherwise
 *
 * @throws Nothing; returns null if not authenticated (fail-closed pattern)
 *
 * @example
 * const user = await getAuthUser(req);
 * if (!user) {
 *   return new Response('Unauthorized', { status: 401 });
 * }
 */
export async function getAuthUser(req: NextRequest): Promise<AuthUser | null> {
  try {
    // Stub: Check for mock Authorization header
    // Production implementation would verify JWT/OAuth/Session
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }

    const token = authHeader.slice(7); // Remove 'Bearer ' prefix
    if (!token) {
      return null;
    }

    // Stub: Decode mock token (format: "user_<userId>")
    // Production: Verify JWT signature, check expiration, etc.
    if (token.startsWith('user_')) {
      return {
        userId: token,
      };
    }

    return null;
  } catch {
    // On any error, fail closed (no auth)
    return null;
  }
}

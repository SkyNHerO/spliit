import {
  isAuthorizedBearerHeader,
  isSessionTokenValid,
  SESSION_COOKIE_NAME,
} from '@/lib/auth'
import { env } from '@/lib/env'
import { cookies, headers } from 'next/headers'

/**
 * Whether the current server request may use protected data. Returns true when
 * authentication is disabled (no `APP_PASSWORD` configured), keeping upstream
 * behaviour for open instances.
 */
export async function isAuthenticatedRequest(): Promise<boolean> {
  const password = env.APP_PASSWORD
  if (!password) return true

  const cookieStore = await cookies()
  if (
    isSessionTokenValid(cookieStore.get(SESSION_COOKIE_NAME)?.value, password)
  ) {
    return true
  }

  const headerStore = await headers()
  return isAuthorizedBearerHeader(headerStore.get('authorization'), password)
}

/**
 * Defense-in-depth guard for server actions: the proxy already blocks
 * unauthenticated requests, and this keeps a direct action invocation from
 * reading or mutating data if a route ever slips past the matcher.
 */
export async function requireAuthenticated(): Promise<void> {
  if (!(await isAuthenticatedRequest())) {
    throw new Error('Unauthorized')
  }
}

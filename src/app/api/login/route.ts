import {
  createSessionToken,
  isSecureRequest,
  safeNextPath,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  verifyPassword,
} from '@/lib/auth'
import { env } from '@/lib/env'
import { NextResponse } from 'next/server'

/**
 * Login form endpoint. Verifies the submitted instance password and, on
 * success, sets the signed session cookie before redirecting to `next`.
 */
export async function POST(request: Request) {
  const url = new URL(request.url)
  const password = env.APP_PASSWORD

  if (!password) {
    return NextResponse.redirect(new URL('/', url), { status: 303 })
  }

  const formData = await request.formData()
  const submitted = formData.get('password')
  const next = safeNextPath(formData.get('next'))

  if (typeof submitted !== 'string' || !verifyPassword(submitted, password)) {
    const loginUrl = new URL('/login', url)
    loginUrl.searchParams.set('error', '1')
    if (next !== '/') loginUrl.searchParams.set('next', next)
    return NextResponse.redirect(loginUrl, { status: 303 })
  }

  const response = NextResponse.redirect(new URL(next, url), { status: 303 })
  response.cookies.set(SESSION_COOKIE_NAME, createSessionToken(password), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  })
  return response
}

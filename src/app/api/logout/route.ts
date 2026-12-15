import { isSecureRequest, SESSION_COOKIE_NAME } from '@/lib/auth'
import { NextResponse } from 'next/server'

/** Clears the session cookie and sends the visitor back to the login page. */
export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL('/login', request.url), {
    status: 303,
  })
  // Drop the service worker's cached copies of pages so a shared browser cannot
  // open them offline after signing out.
  response.headers.set('Clear-Site-Data', '"cache"')
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(request),
    path: '/',
    maxAge: 0,
  })
  return response
}

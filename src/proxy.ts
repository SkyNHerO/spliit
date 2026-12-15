import {
  isAuthorizedBearerHeader,
  isSessionTokenValid,
  safeNextPath,
  SESSION_COOKIE_NAME,
} from '@/lib/auth'
import { env } from '@/lib/env'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Routes reachable without a session:
 * - `/login` and the login/logout endpoints themselves;
 * - health endpoints, so external keep-alive pings work;
 * - cron endpoints, which validate their own CRON_SECRET header.
 */
const PUBLIC_PATHS = ['/api/login', '/api/logout', '/api/health', '/api/cron']

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (publicPath) =>
      pathname === publicPath || pathname.startsWith(`${publicPath}/`),
  )
}

export default function proxy(request: NextRequest) {
  const password = env.APP_PASSWORD
  // No password configured: authentication is disabled for this instance.
  if (!password) return NextResponse.next()

  const { pathname, search } = request.nextUrl
  const authenticated =
    isSessionTokenValid(
      request.cookies.get(SESSION_COOKIE_NAME)?.value,
      password,
    ) ||
    isAuthorizedBearerHeader(request.headers.get('authorization'), password)

  if (pathname === '/login') {
    if (authenticated && request.method === 'GET') {
      const next = safeNextPath(request.nextUrl.searchParams.get('next'))
      return NextResponse.redirect(new URL(next, request.url))
    }
    return NextResponse.next()
  }

  if (isPublicPath(pathname)) return NextResponse.next()
  if (authenticated) return NextResponse.next()

  const isPageNavigation =
    (request.method === 'GET' || request.method === 'HEAD') &&
    !pathname.startsWith('/api/') &&
    !pathname.includes('/expenses/export/')

  if (!isPageNavigation) {
    return new NextResponse(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  }

  const loginUrl = new URL('/login', request.url)
  const nextPath = `${pathname}${search}`
  if (nextPath !== '/') loginUrl.searchParams.set('next', nextPath)
  return NextResponse.redirect(loginUrl)
}

export const config = {
  // Run on pages, tRPC and the other API routes; skip Next.js internals
  // (`/_next/...`) and static assets, which are paths ending in a file
  // extension (images, icons, manifest, sitemap...).
  matcher: [
    '/((?!_next/|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|css|js|map|html|txt|xml|webmanifest|woff|woff2|ttf|otf)$).*)',
  ],
}

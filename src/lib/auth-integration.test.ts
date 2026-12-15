/** @jest-environment node */
/**
 * Verifier regression probes for S9 (instance password): proxy allowlist and
 * status codes, /api/login cookie + redirect rules, /api/logout, open mode,
 * and tRPC / server-action defense in depth.
 */
import { SESSION_COOKIE_NAME, SESSION_TTL_MS } from '@/lib/auth'

const PASSWORD = 'test-secret'
const ORIGIN = 'http://localhost:3000'
const DB_ENV = {
  POSTGRES_URL_NON_POOLING: 'postgresql://localhost/spliit',
  POSTGRES_PRISMA_URL: 'postgresql://localhost/spliit',
}

async function loadApp(password: string | undefined) {
  jest.resetModules()
  Object.assign(process.env, DB_ENV)
  if (password === undefined) delete process.env.APP_PASSWORD
  else process.env.APP_PASSWORD = password
  const [proxyMod, loginMod, logoutMod, authMod, nextServer] =
    await Promise.all([
      import('@/proxy'),
      import('@/app/api/login/route'),
      import('@/app/api/logout/route'),
      import('@/lib/auth'),
      import('next/server'),
    ])
  return {
    proxy: proxyMod.default,
    matcher: proxyMod.config.matcher,
    login: loginMod.POST,
    logout: logoutMod.POST,
    logoutMod,
    auth: authMod,
    NextRequest: nextServer.NextRequest,
  }
}

function isNext(res: Response) {
  return res.headers.get('x-middleware-next') === '1'
}

function loginRequest(
  fields: Record<string, string>,
  headers: Record<string, string> = {},
) {
  return new Request(`${ORIGIN}/api/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  })
}

function cookieFrom(res: Response): string {
  const raw = res.headers.get('set-cookie')!
  const value = raw.split(';')[0].split('=').slice(1).join('=')
  return decodeURIComponent(value)
}

describe('S9 proxy', () => {
  it('redirects unauthenticated page GETs to /login?next=...', async () => {
    const { proxy, NextRequest } = await loadApp(PASSWORD)
    const home = proxy(new NextRequest(`${ORIGIN}/`))
    expect(home.status).toBe(307)
    expect(new URL(home.headers.get('location')!).pathname).toBe('/login')
    expect(
      new URL(home.headers.get('location')!).searchParams.get('next'),
    ).toBeNull()
    const group = proxy(new NextRequest(`${ORIGIN}/groups/abc?x=1`))
    const loc = new URL(group.headers.get('location')!)
    expect(group.status).toBe(307)
    expect(loc.pathname).toBe('/login')
    expect(loc.searchParams.get('next')).toBe('/groups/abc?x=1')
  })

  it('returns 401 for unauthenticated API, tRPC, export, upload and action requests', async () => {
    const { proxy, NextRequest } = await loadApp(PASSWORD)
    const blocked: Array<[string, string]> = [
      ['GET', '/api/trpc/groups.list'],
      ['POST', '/api/trpc/groups.create'],
      ['GET', '/groups/abc/expenses/export/json'],
      ['GET', '/groups/abc/expenses/export/csv'],
      ['POST', '/api/s3-upload'],
      ['POST', '/groups/abc/expenses/create'],
      ['GET', '/api/healthz'],
      ['GET', '/api/loginx'],
      ['GET', '/api/cronx'],
    ]
    for (const [method, path] of blocked) {
      const res = proxy(new NextRequest(`${ORIGIN}${path}`, { method }))
      expect(`${method} ${path} ${res.status}`).toBe(`${method} ${path} 401`)
      expect(await res.json()).toEqual({ error: 'Unauthorized' })
    }
  })

  it('keeps only the documented public paths open', async () => {
    const { proxy, NextRequest } = await loadApp(PASSWORD)
    for (const path of [
      '/login',
      '/api/login',
      '/api/logout',
      '/api/health',
      '/api/health/readiness',
      '/api/health/liveness',
      '/api/cron/purge-deleted-groups',
    ]) {
      expect(
        `${path} ${isNext(proxy(new NextRequest(`${ORIGIN}${path}`)))}`,
      ).toBe(`${path} true`)
    }
  })

  it('accepts a valid session or bearer, rejects tampered, expired and other-password tokens', async () => {
    const { proxy, NextRequest, auth } = await loadApp(PASSWORD)
    const cookie = `${SESSION_COOKIE_NAME}=${auth.createSessionToken(PASSWORD)}`
    const ok = (path: string) =>
      proxy(new NextRequest(`${ORIGIN}${path}`, { headers: { cookie } }))
    expect(isNext(ok('/groups/abc'))).toBe(true)
    expect(isNext(ok('/api/trpc/groups.list'))).toBe(true)

    const tampered = `${cookie.slice(0, -1)}${cookie.endsWith('0') ? '1' : '0'}`
    expect(
      proxy(
        new NextRequest(`${ORIGIN}/groups/abc`, {
          headers: { cookie: tampered },
        }),
      ).status,
    ).toBe(307)
    const expired = auth.createSessionToken(
      PASSWORD,
      Date.now() - SESSION_TTL_MS - 1000,
    )
    expect(
      proxy(
        new NextRequest(`${ORIGIN}/api/trpc/groups.list`, {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${expired}` },
        }),
      ).status,
    ).toBe(401)
    const other = auth.createSessionToken('old-password')
    expect(
      proxy(
        new NextRequest(`${ORIGIN}/groups/abc`, {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${other}` },
        }),
      ).status,
    ).toBe(307)

    const bearer = (value: string) =>
      proxy(
        new NextRequest(`${ORIGIN}/groups/abc/expenses/export/json`, {
          headers: { authorization: value },
        }),
      )
    expect(isNext(bearer(`Bearer ${PASSWORD}`))).toBe(true)
    expect(bearer('Bearer wrong').status).toBe(401)
  })

  it('sanitizes next when redirecting an authenticated /login visit', async () => {
    const { proxy, NextRequest, auth } = await loadApp(PASSWORD)
    const cookie = `${SESSION_COOKIE_NAME}=${auth.createSessionToken(PASSWORD)}`
    const ok = proxy(
      new NextRequest(`${ORIGIN}/login?next=%2Fgroups%2Fabc%3Fx%3D1`, {
        headers: { cookie },
      }),
    )
    expect(ok.headers.get('location')).toBe(`${ORIGIN}/groups/abc?x=1`)
    for (const next of [
      '//evil.example',
      'https://evil.example',
      '/\\evil.example',
      'javascript:alert(1)',
      '/..//evil.example',
    ]) {
      const res = proxy(
        new NextRequest(`${ORIGIN}/login?next=${encodeURIComponent(next)}`, {
          headers: { cookie },
        }),
      )
      expect(res.headers.get('location')).toBe(`${ORIGIN}/`)
    }
  })

  it('matcher covers protected routes and excludes only Next internals and static assets', async () => {
    const { matcher } = await loadApp(PASSWORD)
    expect(matcher).toHaveLength(1)
    const re = new RegExp(`^${matcher[0]}$`)
    for (const p of [
      '/',
      '/login',
      '/groups/abc',
      '/api/login',
      '/api/trpc/groups.list',
      '/api/s3-upload',
      '/api/health/readiness',
      '/groups/abc/expenses/export/json',
      '/groups/abc/expenses/export/csv',
    ]) {
      expect([p, re.test(p)]).toEqual([p, true])
    }
    for (const p of [
      '/_next/static/chunks/main.js',
      '/favicon.ico',
      '/logo.svg',
      '/apple-icon.png',
      '/manifest.webmanifest',
      '/sw.js',
      '/robots.txt',
      '/sitemap.xml',
      '/offline.html',
    ]) {
      expect([p, re.test(p)]).toEqual([p, false])
    }
  })
})

describe('S9 POST /api/login and /api/logout', () => {
  it('sets an HttpOnly SameSite=Lax 30-day path=/ cookie, Secure only over HTTPS', async () => {
    const { login, auth } = await loadApp(PASSWORD)
    const res = await login(
      loginRequest({ password: PASSWORD, next: '/groups/abc?x=1' }),
    )
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/groups/abc?x=1`)
    const setCookie = res.headers.get('set-cookie')!
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie.toLowerCase()).toContain('samesite=lax')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain(`Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`)
    expect(setCookie).not.toContain('Secure')
    const token = cookieFrom(res)
    expect(auth.isSessionTokenValid(token, PASSWORD)).toBe(true)
    const exp = Number(token.split('.')[1])
    expect(exp - Date.now()).toBeGreaterThan(SESSION_TTL_MS - 60_000)
    expect(exp - Date.now()).toBeLessThanOrEqual(SESSION_TTL_MS)

    const secure = await login(
      loginRequest({ password: PASSWORD }, { 'x-forwarded-proto': 'https' }),
    )
    expect(secure.headers.get('set-cookie')).toContain('Secure')
  })

  it('rejects wrong or missing passwords with error redirect and no cookie', async () => {
    const { login } = await loadApp(PASSWORD)
    const invalidFields: Array<Record<string, string>> = [
      { password: 'wrong', next: '/groups/abc' },
      { password: '' },
      {},
      { password: PASSWORD.toUpperCase() },
    ]
    for (const fields of invalidFields) {
      const res = await login(loginRequest(fields))
      expect(res.status).toBe(303)
      expect(res.headers.get('set-cookie')).toBeNull()
      const loc = new URL(res.headers.get('location')!)
      expect(loc.pathname).toBe('/login')
      expect(loc.searchParams.get('error')).toBe('1')
      expect(loc.searchParams.get('next')).toBe(fields.next ?? null)
    }
  })

  it('refuses open redirects via next', async () => {
    const { login } = await loadApp(PASSWORD)
    for (const next of [
      '//evil.example',
      'https://evil.example/p',
      '/\\evil.example',
      'javascript:alert(1)',
      '////evil.example',
      '/groups\r\nSet-Cookie: x=1',
      '/\t/evil.example',
      '/..//evil.example',
      '/.//evil.example',
    ]) {
      const res = await login(loginRequest({ password: PASSWORD, next }))
      const raw = res.headers.get('location')!
      expect(raw).not.toMatch(/[\r\n]/)
      const loc = new URL(raw)
      expect([loc.origin, loc.pathname, loc.search]).toEqual([ORIGIN, '/', ''])
    }
    const same = await login(
      loginRequest({ password: PASSWORD, next: '/groups/a?x=1#y' }),
    )
    expect(same.headers.get('location')).toBe(`${ORIGIN}/groups/a?x=1#y`)
  })

  it('logout clears the cookie and cache and redirects to /login', async () => {
    const { logout, logoutMod } = await loadApp(PASSWORD)
    expect((logoutMod as Record<string, unknown>).GET).toBeUndefined()
    const res = await logout(
      new Request(`${ORIGIN}/api/logout`, { method: 'POST' }),
    )
    expect(res.status).toBe(303)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login')
    expect(res.headers.get('clear-site-data')).toBe('"cache"')
    const setCookie = res.headers.get('set-cookie')!
    expect(setCookie).toMatch(/spliit_session=;/)
    expect(setCookie).toContain('Max-Age=0')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie.toLowerCase()).toContain('samesite=lax')
  })

  it('keeps the app open when APP_PASSWORD is unset', async () => {
    const { proxy, NextRequest, login } = await loadApp(undefined)
    for (const [method, path] of [
      ['GET', '/groups/abc'],
      ['GET', '/api/trpc/groups.list'],
      ['POST', '/api/s3-upload'],
      ['GET', '/groups/abc/expenses/export/json'],
    ] as Array<[string, string]>) {
      expect(
        isNext(proxy(new NextRequest(`${ORIGIN}${path}`, { method }))),
      ).toBe(true)
    }
    const res = await login(loginRequest({ password: 'anything' }))
    expect(res.status).toBe(303)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/')
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('S9 defense in depth', () => {
  const transformer = {
    __esModule: true,
    default: {
      registerCustom() {},
      serialize: (v: unknown) => v,
      deserialize: (v: unknown) => v,
    },
  }

  async function loadTrpc(
    password: string | undefined,
    cookie?: string,
    authorization?: string,
  ) {
    jest.resetModules()
    Object.assign(process.env, DB_ENV)
    if (password === undefined) delete process.env.APP_PASSWORD
    else process.env.APP_PASSWORD = password
    jest.doMock('superjson', () => transformer)
    jest.doMock('next/headers', () => ({
      cookies: async () => ({
        get: (name: string) =>
          name === SESSION_COOKIE_NAME && cookie
            ? { value: cookie }
            : undefined,
      }),
      headers: async () => new Headers(authorization ? { authorization } : {}),
    }))
    const authMod = await import('@/lib/auth')
    const init = await import('@/trpc/init')
    const authServer = await import('@/lib/auth-server')
    const router = init.createTRPCRouter({
      ping: init.baseProcedure.query(() => 'ok'),
    })
    return { caller: router.createCaller({}), authMod, authServer }
  }

  it('rejects unauthenticated tRPC calls and server actions with UNAUTHORIZED', async () => {
    const { caller, authServer } = await loadTrpc(PASSWORD)
    await expect(caller.ping()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    await expect(authServer.requireAuthenticated()).rejects.toThrow(
      'Unauthorized',
    )
  })

  it('accepts valid cookie or bearer for tRPC and server actions', async () => {
    const cookie = (await loadTrpc(PASSWORD)).authMod.createSessionToken(
      PASSWORD,
    )
    const withCookie = await loadTrpc(PASSWORD, cookie)
    await expect(withCookie.caller.ping()).resolves.toBe('ok')
    await expect(
      withCookie.authServer.requireAuthenticated(),
    ).resolves.toBeUndefined()
    const withBearer = await loadTrpc(PASSWORD, undefined, `Bearer ${PASSWORD}`)
    await expect(withBearer.caller.ping()).resolves.toBe('ok')
    expect(await withBearer.authServer.isAuthenticatedRequest()).toBe(true)
    const wrong = await loadTrpc(PASSWORD, undefined, 'Bearer wrong')
    await expect(wrong.caller.ping()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    const expired = await loadTrpc(
      PASSWORD,
      withCookie.authMod.createSessionToken(
        PASSWORD,
        Date.now() - SESSION_TTL_MS - 1000,
      ),
    )
    await expect(expired.caller.ping()).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })

  it('stays open without APP_PASSWORD', async () => {
    const { caller, authServer } = await loadTrpc(undefined)
    await expect(caller.ping()).resolves.toBe('ok')
    await expect(authServer.requireAuthenticated()).resolves.toBeUndefined()
  })
})

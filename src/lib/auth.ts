import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Instance-wide password protection helpers.
 *
 * The whole instance shares a single password (`APP_PASSWORD`). A successful
 * login receives a stateless session token: `<version>.<expiresAt>.<hmac>`,
 * signed with a key derived from the password. Changing the password therefore
 * invalidates every existing session automatically.
 */

export const SESSION_COOKIE_NAME = 'spliit_session'
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

const TOKEN_VERSION = 'v1'
const TOKEN_SIGNATURE_PATTERN = /^[0-9a-f]{64}$/
const SAFE_PATH_ORIGIN = 'http://spliit.invalid'

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest()
}

function constantTimeEqual(a: string, b: string): boolean {
  // Hash both sides first so they always have the same length and
  // timingSafeEqual never throws, whatever the caller sent.
  return timingSafeEqual(sha256(a), sha256(b))
}

/** Compares a submitted password against the configured one without leaking timing. */
export function verifyPassword(candidate: string, expected: string): boolean {
  if (!expected) return false
  return constantTimeEqual(candidate, expected)
}

function signingKey(password: string): Buffer {
  return createHash('sha256')
    .update(`spliit-session:${password}`, 'utf8')
    .digest()
}

function signExpiry(expiresAt: number, password: string): string {
  return createHmac('sha256', signingKey(password))
    .update(`${TOKEN_VERSION}:${expiresAt}`)
    .digest('hex')
}

/** Creates a session token valid for `SESSION_TTL_MS` from `now`. */
export function createSessionToken(password: string, now = Date.now()): string {
  const expiresAt = now + SESSION_TTL_MS
  return `${TOKEN_VERSION}.${expiresAt}.${signExpiry(expiresAt, password)}`
}

/** Checks a session token's signature, format and expiry. */
export function isSessionTokenValid(
  token: string | null | undefined,
  password: string,
  now = Date.now(),
): boolean {
  if (!password || !token) return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [version, expiresAtText, signature] = parts
  if (version !== TOKEN_VERSION) return false
  if (!/^\d{1,16}$/.test(expiresAtText)) return false
  const expiresAt = Number(expiresAtText)
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false
  if (!TOKEN_SIGNATURE_PATTERN.test(signature)) return false
  const expected = signExpiry(expiresAt, password)
  return timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(expected, 'hex'),
  )
}

/**
 * Whether an `Authorization` header carries the instance password as a bearer
 * token. Used by scheduled jobs (the weekly backup) that cannot log in.
 */
export function isAuthorizedBearerHeader(
  headerValue: string | null | undefined,
  password: string,
): boolean {
  if (!password || !headerValue) return false
  const match = /^bearer\s+(.+)$/i.exec(headerValue.trim())
  if (!match) return false
  return constantTimeEqual(match[1], password)
}

/**
 * Whether the incoming request reached us over HTTPS, so the session cookie
 * can carry the `Secure` flag. Reads `X-Forwarded-Proto` first because that is
 * what a TLS-terminating proxy (Vercel included) sets.
 */
export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto')
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https'
  }
  return new URL(request.url).protocol === 'https:'
}

/**
 * Returns `value` when it is a same-origin path (so it is safe to redirect to
 * after logging in), or `/` otherwise. Rejects absolute URLs, protocol-relative
 * URLs, backslashes and control characters.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== 'string') return '/'
  if (!value.startsWith('/') || value.startsWith('//')) return '/'
  if (value.includes('\\') || /[\u0000-\u001f\u007f]/.test(value)) return '/'
  try {
    const parsed = new URL(value, SAFE_PATH_ORIGIN)
    if (parsed.origin !== SAFE_PATH_ORIGIN) return '/'
    const path = `${parsed.pathname}${parsed.search}${parsed.hash}`
    // Dot-segment normalization can turn `/..//host` into `//host`, which the
    // next `new URL(path, base)` would resolve as a protocol-relative URL.
    if (!path.startsWith('/') || path.startsWith('//')) return '/'
    return path
  } catch {
    return '/'
  }
}

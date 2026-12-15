import {
  createSessionToken,
  isAuthorizedBearerHeader,
  isSessionTokenValid,
  safeNextPath,
  SESSION_TTL_MS,
  verifyPassword,
} from './auth'

describe('verifyPassword', () => {
  it('accepts the exact password', () => {
    expect(verifyPassword('correct horse', 'correct horse')).toBe(true)
  })

  it('rejects a different password', () => {
    expect(verifyPassword('correct horse', 'correct horsf')).toBe(false)
    expect(verifyPassword('', 'correct horse')).toBe(false)
  })

  it('rejects everything when no password is configured', () => {
    expect(verifyPassword('', '')).toBe(false)
    expect(verifyPassword('anything', '')).toBe(false)
  })
})

describe('session tokens', () => {
  const password = 'correct horse'
  const now = 1_800_000_000_000

  it('is valid right after creation and until it expires', () => {
    const token = createSessionToken(password, now)
    expect(isSessionTokenValid(token, password, now)).toBe(true)
    expect(isSessionTokenValid(token, password, now + SESSION_TTL_MS - 1)).toBe(
      true,
    )
  })

  it('expires after its lifetime', () => {
    const token = createSessionToken(password, now)
    expect(isSessionTokenValid(token, password, now + SESSION_TTL_MS)).toBe(
      false,
    )
  })

  it('stops being valid when the password changes', () => {
    const token = createSessionToken(password, now)
    expect(isSessionTokenValid(token, 'another password', now)).toBe(false)
  })

  it('rejects a tampered expiry or signature', () => {
    const token = createSessionToken(password, now)
    const [version, expiresAt, signature] = token.split('.')

    const extended = `${version}.${Number(expiresAt) + SESSION_TTL_MS}.${signature}`
    expect(isSessionTokenValid(extended, password, now)).toBe(false)

    const flipped = signature.startsWith('0')
      ? `1${signature.slice(1)}`
      : `0${signature.slice(1)}`
    expect(
      isSessionTokenValid(`${version}.${expiresAt}.${flipped}`, password, now),
    ).toBe(false)
  })

  it('rejects malformed tokens and missing inputs', () => {
    const token = createSessionToken(password, now)
    const [version, expiresAt, signature] = token.split('.')
    const invalid = [
      undefined,
      null,
      '',
      'not-a-token',
      `${version}.${expiresAt}`,
      `v2.${expiresAt}.${signature}`,
      `${version}.soon.${signature}`,
      `${version}.${expiresAt}.not-hex`,
      `${version}.${expiresAt}.${signature}extra`,
      `${version}.${expiresAt}.zz${signature.slice(2)}`,
    ]
    for (const candidate of invalid) {
      expect(isSessionTokenValid(candidate, password, now)).toBe(false)
    }
    expect(isSessionTokenValid(token, '', now)).toBe(false)
  })
})

describe('isAuthorizedBearerHeader', () => {
  const password = 'correct horse'

  it('accepts the configured password as a bearer token', () => {
    expect(isAuthorizedBearerHeader(`Bearer ${password}`, password)).toBe(true)
    expect(isAuthorizedBearerHeader(`bearer ${password}`, password)).toBe(true)
  })

  it('rejects missing, malformed or wrong headers', () => {
    expect(isAuthorizedBearerHeader(null, password)).toBe(false)
    expect(isAuthorizedBearerHeader('', password)).toBe(false)
    expect(isAuthorizedBearerHeader('Bearer wrong', password)).toBe(false)
    expect(isAuthorizedBearerHeader(`Basic ${password}`, password)).toBe(false)
    expect(isAuthorizedBearerHeader(password, password)).toBe(false)
  })

  it('rejects everything when no password is configured', () => {
    expect(isAuthorizedBearerHeader('Bearer ', '')).toBe(false)
    expect(isAuthorizedBearerHeader(`Bearer ${password}`, '')).toBe(false)
  })
})

describe('safeNextPath', () => {
  it('keeps internal paths with their query and hash', () => {
    expect(safeNextPath('/groups/abc?x=1#balances')).toBe(
      '/groups/abc?x=1#balances',
    )
    expect(safeNextPath('/')).toBe('/')
  })

  it('falls back to the home page for missing or external targets', () => {
    const unsafe = [
      undefined,
      null,
      '',
      'groups',
      '//evil.example',
      'https://evil.example/groups',
      '/\\evil.example',
      '/%5cevil.example'.replace('%5c', '\\'),
      'javascript:alert(1)',
      '/groups\r\nSet-Cookie: x=1',
      '////evil.example',
      '/..//evil.example',
      '/.//evil.example',
      '/a/..//evil.example',
      '/%2e%2e//evil.example',
      '/..//evil.example/path?x=1',
    ]
    for (const candidate of unsafe) {
      expect(safeNextPath(candidate)).toBe('/')
    }
  })
})

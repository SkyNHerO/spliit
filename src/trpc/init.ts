import { Prisma } from '@/generated/prisma/client'
import {
  isAuthorizedBearerHeader,
  isSessionTokenValid,
  SESSION_COOKIE_NAME,
} from '@/lib/auth'
import { env } from '@/lib/env'
import { initTRPC, TRPCError } from '@trpc/server'
import { cookies, headers } from 'next/headers'
import { cache } from 'react'
import superjson from 'superjson'

superjson.registerCustom<Prisma.Decimal, string>(
  {
    isApplicable: (v): v is Prisma.Decimal => Prisma.Decimal.isDecimal(v),
    serialize: (v) => v.toJSON(),
    deserialize: (v) => new Prisma.Decimal(v),
  },
  'decimal.js',
)

export const createTRPCContext = cache(async () => {
  /**
   * @see: https://trpc.io/docs/server/context
   */
  return {}
})

// Avoid exporting the entire t-object
// since it's not very descriptive.
// For instance, the use of a t variable
// is common in i18n libraries.
const t = initTRPC.create({
  /**
   * @see https://trpc.io/docs/server/data-transformers
   */
  transformer: superjson,
})

/**
 * Defense-in-depth authentication for every procedure. The proxy already
 * rejects unauthenticated requests; checking here too keeps the API closed
 * even if a path ever bypassed the matcher (or a procedure is invoked from a
 * new route). Disabled while APP_PASSWORD is unset.
 */
const requireAuthentication = t.middleware(async ({ next }) => {
  const password = env.APP_PASSWORD
  if (!password) return next()

  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const authenticated =
    isSessionTokenValid(token, password) ||
    isAuthorizedBearerHeader((await headers()).get('authorization'), password)
  if (!authenticated) {
    throw new TRPCError({
      code: 'UNAUTHORIZED',
      message: 'Authentication required',
    })
  }
  return next()
})

// Base router and procedure helpers
export const createTRPCRouter = t.router
export const baseProcedure = t.procedure.use(requireAuthentication)

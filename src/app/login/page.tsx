import { LoginForm } from '@/app/login/login-form'
import { safeNextPath } from '@/lib/auth'
import { env } from '@/lib/env'
import { getTranslations } from 'next-intl/server'
import { redirect } from 'next/navigation'

type Props = {
  searchParams: Promise<{ error?: string; next?: string }>
}

export async function generateMetadata() {
  const t = await getTranslations('Login')
  return { title: t('title') }
}

export default async function LoginPage({ searchParams }: Props) {
  // Without APP_PASSWORD the instance is open: there is nothing to log into.
  if (!env.APP_PASSWORD) redirect('/')

  const { error, next } = await searchParams
  const t = await getTranslations('Login')

  return (
    <main className="flex-1 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm rounded-lg border bg-background p-6 shadow-sm">
        <h1 className="text-xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
        <LoginForm next={safeNextPath(next)} invalid={error === '1'} />
      </div>
    </main>
  )
}

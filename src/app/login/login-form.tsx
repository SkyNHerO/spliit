import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getTranslations } from 'next-intl/server'

type Props = {
  next: string
  invalid: boolean
}

export async function LoginForm({ next, invalid }: Props) {
  const t = await getTranslations('Login')
  return (
    <form
      action="/api/login"
      method="post"
      className="mt-6 flex flex-col gap-4"
    >
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">{t('passwordLabel')}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
        />
      </div>
      {invalid && (
        <p role="alert" className="text-sm text-destructive">
          {t('invalidPassword')}
        </p>
      )}
      <Button type="submit">{t('submit')}</Button>
    </form>
  )
}

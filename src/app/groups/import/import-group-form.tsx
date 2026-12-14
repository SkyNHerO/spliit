'use client'

import { saveRecentGroup } from '@/app/groups/recent-groups-helpers'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FormEvent, useRef, useState } from 'react'
import { importGroup } from './actions'

export function ImportGroupForm() {
  const t = useTranslations('Groups.Import')
  const router = useRouter()
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const file = fileRef.current?.files?.[0]
    if (!file) {
      setError(t('missingFile'))
      return
    }

    setError(null)
    setPending(true)
    try {
      const result = await importGroup(await file.text())
      if ('error' in result) {
        setError(
          result.error === 'tooLarge'
            ? t('tooLarge')
            : result.error === 'invalid'
              ? t('invalid')
              : t('failed'),
        )
        return
      }

      saveRecentGroup({ id: result.groupId, name: result.groupName })
      router.push(`/groups/${result.groupId}`)
    } catch {
      setError(t('failed'))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="backup" className="text-sm font-medium">
              {t('fileLabel')}
            </label>
            <input
              id="backup"
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              required
              className="mt-2 block w-full text-sm"
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t('importing') : t('submit')}
            </Button>
            <Button type="button" variant="secondary" asChild>
              <Link href="/groups">{t('cancel')}</Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

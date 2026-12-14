import { getTranslations } from 'next-intl/server'
import { ImportGroupForm } from './import-group-form'

export async function generateMetadata() {
  const t = await getTranslations('Groups.Import')

  return {
    title: t('title'),
  }
}

export default function ImportGroupPage() {
  return <ImportGroupForm />
}

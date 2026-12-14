'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { useToast } from '@/components/ui/use-toast'
import type { Currency } from '@/lib/currency'
import type { ParticipantStatementResponse } from '@/lib/statement'
import { formatCurrency, formatDateOnly } from '@/lib/utils'
import { FileText, Paperclip } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'
import { getParticipantStatement } from './participant-statement-actions'

type Props = {
  groupId: string
  participant: { id: string; name: string }
  currency: Currency
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      (
        {
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        } as Record<string, string>
      )[character],
  )

export function ParticipantStatementButton({
  groupId,
  participant,
  currency,
}: Props) {
  const t = useTranslations('Balances.Statements')
  const locale = useLocale()
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [statement, setStatement] =
    useState<ParticipantStatementResponse | null>(null)

  const load = async () => {
    if (statement || loading) return
    setLoading(true)
    setFailed(false)
    try {
      const response = await getParticipantStatement(groupId, participant.id)
      if (response) setStatement(response)
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const handleOpenChange = (value: boolean) => {
    setOpen(value)
    if (value) void load()
  }

  const dateLabel = (date: string) =>
    formatDateOnly(new Date(`${date}T00:00:00`), locale, {
      dateStyle: 'short',
    })

  const netLabel = !statement
    ? ''
    : statement.net > 0
      ? t('netOwed')
      : statement.net < 0
        ? t('netOwedTo')
        : t('netSettled')

  const netAmount =
    statement && statement.net !== 0
      ? formatCurrency(currency, Math.abs(statement.net), locale)
      : null

  const totalLabel = () => {
    if (!statement) return ''
    if (statement.net === 0) return t('netSettled')
    return `${netLabel}: ${netAmount}`
  }

  const buildText = () => {
    if (!statement) return ''
    const lines = statement.lines.map((line) => {
      const receipts = line.documents.length
        ? `\n  ${t('receipt')}: ${line.documents.join(' ')}`
        : ''
      return `• ${dateLabel(line.date)} — ${line.title} — ${formatCurrency(currency, line.share, locale)}${receipts}`
    })
    return [
      statement.groupName,
      '',
      t('greeting', { name: statement.participantName }),
      totalLabel(),
      ...(lines.length > 0 ? lines : [t('noLines')]),
    ].join('\n')
  }

  const copy = async () => {
    const text = buildText()
    if (!text) return
    await navigator.clipboard.writeText(text)
    toast({ description: t('copied') })
  }

  const share = async () => {
    const text = buildText()
    if (!text) return
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch {
        // The user cancelled the share sheet; fall back to copying.
      }
    }
    await copy()
  }

  const print = () => {
    if (!statement) return
    const win = window.open('', '_blank', 'width=820,height=920')
    if (!win) return
    const rows = statement.lines
      .map((line) => {
        const images = line.documents
          .map(
            (url) =>
              `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(url)}" alt="" /></a>`,
          )
          .join('')
        return `<section class="line">
          <div class="line-head">
            <strong>${escapeHtml(dateLabel(line.date))} — ${escapeHtml(line.title)}</strong>
            <span>${escapeHtml(formatCurrency(currency, line.share, locale))}</span>
          </div>
          ${images ? `<div class="receipts">${images}</div>` : ''}
        </section>`
      })
      .join('')
    win.document.write(`<!doctype html><html><head><meta charset="utf-8">
      <title>${escapeHtml(statement.participantName)}</title>
      <style>
        body { font-family: system-ui, sans-serif; margin: 32px; color: #111; }
        h1 { font-size: 20px; margin: 0 0 4px; }
        .muted { color: #666; font-size: 12px; }
        .total { font-size: 18px; font-weight: 600; margin: 24px 0; }
        .line { border-top: 1px solid #ddd; padding: 12px 0; }
        .line-head { display: flex; justify-content: space-between; gap: 16px; align-items: baseline; }
        .receipts { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 8px; }
        .receipts a { display: block; }
        .receipts img { max-width: 300px; max-height: 300px; border: 1px solid #ddd; border-radius: 4px; }
      </style></head><body>
      <h1>${escapeHtml(statement.groupName)}</h1>
      <p class="muted">${escapeHtml(t('greeting', { name: statement.participantName }))}</p>
      <div class="total">${escapeHtml(totalLabel())}</div>
      ${rows || `<p>${escapeHtml(t('noLines'))}</p>`}
      </body></html>`)
    win.document.close()
    win.focus()
    // Wait for the receipt images so the PDF includes them, but never hang if
    // one of them fails to load.
    let printed = false
    const doPrint = () => {
      if (printed) return
      printed = true
      win.print()
    }
    win.addEventListener('load', doPrint, { once: true })
    setTimeout(doPrint, 1500)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" size="sm">
          <FileText className="w-4 h-4 mr-2" />
          {participant.name}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogTitle>{t('dialogTitle', { name: participant.name })}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('description')}
        </DialogDescription>

        {loading ? (
          <p className="text-sm text-muted-foreground">{t('loading')}</p>
        ) : failed ? (
          <p className="text-sm text-destructive">{t('error')}</p>
        ) : statement ? (
          <div className="space-y-4">
            <div className="border-b pb-3">
              <p className="text-sm text-muted-foreground">{statement.groupName}</p>
              <p className="mt-2 text-sm text-muted-foreground">
                {statement.net === 0 ? '' : netLabel}
              </p>
              <p className="text-3xl font-semibold">
                {statement.net === 0 ? t('netSettled') : netAmount}
              </p>
            </div>
            <div className="max-h-[45vh] overflow-y-auto rounded-md border p-3 text-sm">
              {statement.lines.length === 0 ? (
                <p className="text-muted-foreground">{t('noLines')}</p>
              ) : (
                <>
                  <p className="mb-2 text-xs text-muted-foreground">
                    {t('expenseCount', { count: statement.lines.length })}
                  </p>
                  <ul className="space-y-3">
                    {statement.lines.map((line) => (
                      <li key={line.id} className="border-t pt-3 first:border-t-0 first:pt-0">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="font-medium">
                            {dateLabel(line.date)} — {line.title}
                          </p>
                          <span className="whitespace-nowrap font-semibold">
                            {formatCurrency(currency, line.share, locale)}
                          </span>
                        </div>
                        {line.documents.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {line.documents.map((url, index) => (
                              <a
                                key={url}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2 hover:text-foreground"
                              >
                                <Paperclip className="h-3 w-3" />
                                {t('receipt')} {index + 1}
                              </a>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={share}>
                {t('shareButton')}
              </Button>
              <Button type="button" variant="secondary" onClick={copy}>
                {t('copy')}
              </Button>
              <Button type="button" variant="secondary" onClick={print}>
                {t('print')}
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

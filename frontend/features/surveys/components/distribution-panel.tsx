'use client'

import { useState, type FormEvent } from 'react'
import { FormField } from '@/components/shared/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { formatNumber } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'
import { cn } from '@/lib/utils'
import type { DistributionChannel, DistributionStat, Survey } from '../types'

const CHANNELS: DistributionChannel[] = ['email', 'whatsapp', 'link']

function parseRecipients(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

interface DistributionPanelProps {
  survey: Survey
  stats: DistributionStat[]
}

export function DistributionPanel({ survey, stats }: DistributionPanelProps) {
  const { dict, format, locale } = useI18n()
  const copy = dict.surveys.distribution
  const surveyPath = `/respond/${survey.token}`
  const [channel, setChannel] = useState<DistributionChannel>('email')
  const [recipients, setRecipients] = useState('')
  const [message, setMessage] = useState(() => format(copy.defaultMessage, { link: surveyPath }))
  const [queuedCount, setQueuedCount] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)

  function handleQueue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setQueuedCount(parseRecipients(recipients).length)
  }

  async function handleCopyLink() {
    const url = new URL(surveyPath, window.location.origin).toString()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const channelStats = stats.filter((stat) => stat.channel === channel)

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
      <fieldset className="min-w-0 space-y-4">
        <legend className="sr-only">{copy.channel}</legend>
        <div role="radiogroup" aria-label={copy.channel} className="flex flex-wrap gap-2">
          {CHANNELS.map((option) => (
            <label
              key={option}
              className={cn(
                'flex min-h-11 cursor-pointer items-center rounded-md border border-border px-4 text-sm font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
                channel === option ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
              )}
            >
              <input
                type="radio"
                name={`channel-${survey.id}`}
                value={option}
                checked={channel === option}
                onChange={() => {
                  setChannel(option)
                  setQueuedCount(null)
                }}
                className="sr-only"
              />
              {copy[option]}
            </label>
          ))}
        </div>

        {channel === 'link' ? (
          <div className="space-y-3">
            <FormField id={`survey-link-${survey.id}`} label={copy.linkLabel}>
              <Input id={`survey-link-${survey.id}`} readOnly dir="ltr" value={surveyPath} className="font-mono text-sm" />
            </FormField>
            <Button type="button" variant="outline" onClick={handleCopyLink}>
              {copy.copyLink}
            </Button>
            {copied && (
              <p role="status" className="text-sm text-success">
                {copy.copied}
              </p>
            )}
            <p className="text-sm leading-relaxed text-muted-foreground">{copy.linkNote}</p>
          </div>
        ) : (
          <form onSubmit={handleQueue} className="space-y-4">
            <FormField id={`recipients-${survey.id}`} label={copy.recipients}>
              <Textarea
                id={`recipients-${survey.id}`}
                rows={4}
                dir="ltr"
                value={recipients}
                onChange={(event) => setRecipients(event.target.value)}
                aria-describedby={`recipients-note-${survey.id}`}
              />
            </FormField>
            <FormField id={`message-${survey.id}`} label={copy.message}>
              <Textarea id={`message-${survey.id}`} rows={4} value={message} onChange={(event) => setMessage(event.target.value)} />
            </FormField>
            <p id={`recipients-note-${survey.id}`} className="text-sm leading-relaxed text-muted-foreground">
              {channel === 'whatsapp' ? copy.whatsappNote : copy.emailNote}
            </p>
            <Button type="submit">{copy.send}</Button>
            {queuedCount === 0 && (
              <p role="alert" className="text-sm text-destructive">
                {copy.emptyRecipients}
              </p>
            )}
            {queuedCount !== null && queuedCount > 0 && (
              <p role="status" className="text-sm text-success">
                {format(copy.queued, { count: queuedCount })}
              </p>
            )}
          </form>
        )}
      </fieldset>

      <section aria-labelledby={`delivery-heading-${survey.id}`} className="h-fit space-y-3 rounded-lg border border-border bg-card p-4">
        <h3 id={`delivery-heading-${survey.id}`} className="text-sm font-semibold">
          {copy.deliveryTitle}
        </h3>
        {channelStats.length === 0 ? (
          <p className="text-sm text-muted-foreground">{copy.notSent}</p>
        ) : (
          channelStats.map((stat) => (
            <dl key={stat.channel} className="grid grid-cols-3 gap-3 text-center">
              <div>
                <dt className="text-xs text-muted-foreground">{copy.sent}</dt>
                <dd className="text-lg font-semibold">{formatNumber(stat.sent, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{copy.opened}</dt>
                <dd className="text-lg font-semibold">{formatNumber(stat.opened, locale)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{copy.completed}</dt>
                <dd className="text-lg font-semibold">{formatNumber(stat.completed, locale)}</dd>
              </div>
            </dl>
          ))
        )}
      </section>
    </div>
  )
}

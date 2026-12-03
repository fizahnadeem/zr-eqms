'use client'

import { Button } from '@/components/ui/button'
import type { EvidenceItem } from '@/features/evidence/types'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/lib/i18n/i18n-context'

export function EvidenceVersions({ item, canEdit, onNewVersion }: { item: EvidenceItem; canEdit: boolean; onNewVersion: () => void }) {
  const { dict, format, locale } = useI18n()
  const copy = dict.evidence.versions
  const versions = [...item.versions].sort((a, b) => b.version - a.version)

  return (
    <section aria-labelledby="evidence-versions-heading" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="evidence-versions-heading" className="font-medium">
            {copy.title}
          </h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
        </div>
        {canEdit && (
          <Button size="sm" variant="outline" onClick={onNewVersion}>
            {copy.newVersion}
          </Button>
        )}
      </div>
      <ol className="space-y-2">
        {versions.map((version) => (
          <li key={version.version} className="space-y-1 rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{format(copy.version, { version: version.version })}</p>
            <p className="text-muted-foreground">
              {format(copy.uploadedBy, { name: version.uploadedBy })} · {formatDate(version.uploadedAt, locale)}
            </p>
            {version.note && <p>{version.note}</p>}
          </li>
        ))}
      </ol>
    </section>
  )
}

'use client'

import { SUGGESTED_CRITERIA_BY_TYPE } from '@/features/evidence/data'
import type { EvidenceInput, EvidenceItem, ProcessingStatus, TagStatus } from '@/features/evidence/types'
import { today } from '@/lib/clock'
import { updateAudited, updateState } from '../eqms-store'

function nextEvidenceId(items: EvidenceItem[]): string {
  const highest = items.reduce((max, item) => Math.max(max, Number(item.id.slice(3))), 0)
  return `EV-${String(highest + 1).padStart(3, '0')}`
}

/** Creates the record in "processing" state and returns its id. Tags appear once processing finishes. */
export function addEvidence(input: EvidenceInput): string {
  let id = ''
  updateAudited('evidenceUploaded', input.title, (current) => {
    id = nextEvidenceId(current.evidence)
    const item: EvidenceItem = {
      id,
      title: input.title,
      type: input.type,
      program: input.program,
      fileName: input.fileName,
      sizeKb: input.sizeKb,
      owner: input.owner,
      expiresOn: input.expiresOn,
      uploadedAt: today(),
      processing: 'processing',
      language: 'en',
      scanned: /\.(jpe?g|png|tiff?)$/i.test(input.fileName),
      tags: [],
      versions: [{ version: 1, uploadedAt: today(), uploadedBy: input.owner, note: input.note || 'Initial upload' }],
    }
    return { ...current, evidence: [item, ...current.evidence] }
  })
  return id
}

/** Mock worker result: marks the file ready and attaches AI tag suggestions. */
export function finishProcessing(id: string, status: Extract<ProcessingStatus, 'ready' | 'failed'> = 'ready') {
  updateState((current) => ({
    ...current,
    evidence: current.evidence.map((item) => {
      if (item.id !== id) return item
      if (status === 'failed') return { ...item, processing: 'failed' }
      const tags = SUGGESTED_CRITERIA_BY_TYPE[item.type].map((criterionId, index) => ({
        id: `${id}-tag-${index}`,
        criterionId,
        status: 'suggested' as const,
        confidence: Math.max(0.5, 0.8 - index * 0.1),
      }))
      return { ...item, processing: 'ready', tags }
    }),
  }))
}

export function addEvidenceVersion(id: string, input: EvidenceInput) {
  updateAudited('evidenceVersioned', `${id} ${input.fileName}`, (current) => ({
    ...current,
    evidence: current.evidence.map((item) => {
      if (item.id !== id) return item
      const version = {
        version: item.versions.length + 1,
        uploadedAt: today(),
        uploadedBy: input.owner,
        note: input.note || 'Replaced file',
      }
      return {
        ...item,
        owner: input.owner,
        expiresOn: input.expiresOn,
        fileName: input.fileName,
        sizeKb: input.sizeKb,
        versions: [...item.versions, version],
      }
    }),
  }))
}

export function deleteEvidence(id: string) {
  updateAudited('evidenceDeleted', id, (current) => ({
    ...current,
    evidence: current.evidence.filter((item) => item.id !== id),
  }))
}

export function setTagStatus(evidenceId: string, tagId: string, criterionId: string, status: Exclude<TagStatus, 'suggested'>) {
  updateAudited(status === 'accepted' ? 'tagAccepted' : 'tagRejected', `${evidenceId} → ${criterionId}`, (current) => ({
    ...current,
    evidence: current.evidence.map((item) =>
      item.id !== evidenceId
        ? item
        : { ...item, tags: item.tags.map((tag) => (tag.id === tagId ? { ...tag, status } : tag)) },
    ),
  }))
}

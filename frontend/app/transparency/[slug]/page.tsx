import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { RateLimitedState } from '@/components/shared/rate-limited-state'
import { PublicTransparencyPage } from '@/features/transparency/components/public-transparency'
import type { PublicTransparency } from '@/features/governance/types'
import { type PublicRead, readPublic } from '@/lib/api/forwarding'
import { apiFetch } from '@/lib/api/server-client'
import { interpolate } from '@/lib/i18n/dictionaries'
import { getServerDictionary } from '@/lib/i18n/server'

/**
 * GOV-1: a university's public page. Unknown, switched off, or unreachable: "not found", and nothing says which.
 * Only what people approved and published comes back from the API, with no personal names. apiFetch forwards the
 * visitor's address, so the API's per-address limit counts each visitor; its 429 shows "try again later".
 */
const getPage = cache(async (slug: string): Promise<PublicRead<PublicTransparency>> => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return { kind: 'missing' }
  try {
    return await readPublic<PublicTransparency>(await apiFetch(`/v1/public/transparency/${slug}`))
  } catch {
    return { kind: 'missing' }
  }
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const [{ dict }, read] = await Promise.all([getServerDictionary(), getPage(slug)])
  if (read.kind !== 'found') return { title: dict.transparency.eyebrow, robots: { index: false } }
  return {
    title: interpolate(dict.transparency.title, { university: read.value.university }),
    description: dict.transparency.description,
  }
}

export default async function UniversityTransparencyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [{ dict, locale }, read] = await Promise.all([getServerDictionary(), getPage(slug)])
  if (read.kind === 'rateLimited') return <RateLimitedState dict={dict} retryHref={`/transparency/${slug}`} />
  if (read.kind === 'missing') notFound()
  return <PublicTransparencyPage page={read.value} dict={dict} locale={locale} />
}

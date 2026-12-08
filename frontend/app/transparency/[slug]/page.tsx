import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { PublicTransparencyPage } from '@/features/transparency/components/public-transparency'
import type { PublicTransparency } from '@/features/governance/types'
import { apiFetch } from '@/lib/api/server-client'
import { interpolate } from '@/lib/i18n/dictionaries'
import { getServerDictionary } from '@/lib/i18n/server'

/**
 * GOV-1: a university's public page. Unknown, switched off, or unreachable: "not found", and nothing says which.
 * Only what people approved and published comes back from the API, with no personal names.
 */
const getPage = cache(async (slug: string): Promise<PublicTransparency | null> => {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null
  try {
    const response = await apiFetch(`/v1/public/transparency/${slug}`)
    return response.ok ? ((await response.json()) as PublicTransparency) : null
  } catch {
    return null
  }
})

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const [{ dict }, page] = await Promise.all([getServerDictionary(), getPage(slug)])
  if (!page) return { title: dict.transparency.eyebrow, robots: { index: false } }
  return {
    title: interpolate(dict.transparency.title, { university: page.university }),
    description: dict.transparency.description,
  }
}

export default async function UniversityTransparencyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [{ dict, locale }, page] = await Promise.all([getServerDictionary(), getPage(slug)])
  if (!page) notFound()
  return <PublicTransparencyPage page={page} dict={dict} locale={locale} />
}

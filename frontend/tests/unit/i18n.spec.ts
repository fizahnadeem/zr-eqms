import { expect, test } from '@playwright/test'
import { ar } from '@/lib/i18n/ar'
import { en } from '@/lib/i18n/en'

function leafPaths(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix]
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leafPaths(child, prefix ? `${prefix}.${key}` : key))
}

test('Arabic dictionary has exactly the English keys, none empty', () => {
  expect(leafPaths(ar).sort()).toEqual(leafPaths(en).sort())
  const empty = leafPaths(ar).filter((path) => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], ar) === '')
  expect(empty).toEqual([])
})

test('placeholders match between languages', () => {
  const read = (dict: unknown, path: string) => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], dict) as string
  const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(',')
  const mismatched = leafPaths(en).filter((path) => tokens(read(en, path)) !== tokens(read(ar, path)))
  expect(mismatched).toEqual([])
})
